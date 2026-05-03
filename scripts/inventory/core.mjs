/**
 * Repository inventory core for the legacy 2026 Markdown corpus.
 *
 * All functions are pure with respect to the filesystem except analyzeFile /
 * scanRepository, which only read. CLI/IO concerns live in cli.mjs.
 */
import { createHash } from 'node:crypto';
import * as defaultFs from 'node:fs';

export const BASELINE_VERSION = '0.1.0';
export const MILESTONE = 'M1';
export const LEGACY_YEAR = '2026';
export const INVENTORY_SCHEMA_VERSION = '1.0.0';

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });
const FULLWIDTH_COLON = '：';
const ASCII_COLON = ':';

export const MARKERS = Object.freeze({
  promoHeader: '✅ 信誉平台：',
  digestHeader: 'AI Builders Digest',
  headline: '原标题：',
});

const LEGACY_FILENAME_RE = /^\{?(2026)([^{}:：\r\n/\\]*?)(?:([：:])([^{}\r\n/\\]*?))?-([^{}\r\n/\\]+?)\.md$/u;

/**
 * Parse a legacy filename into structured components.
 * Accepted shapes:
 *   {2026<KICKER>：<TOPIC>-<SOURCE>.md   (canonical)
 *   {2026<KICKER><TOPIC>-<SOURCE>.md    (colon-less variant)
 *
 * @param {string} filename basename only
 * @returns {{ok:boolean, filename:string, year:string|null, kicker:string|null,
 *   topic:string|null, source:string|null, hasColon:boolean,
 *   leadingBrace:boolean, errors:string[], warnings:string[]}}
 */
export function parseLegacyFilename(filename) {
  const result = {
    ok: false,
    filename,
    year: null,
    kicker: null,
    topic: null,
    source: null,
    hasColon: false,
    leadingBrace: false,
    errors: [],
    warnings: [],
  };

  if (typeof filename !== 'string' || filename.length === 0) {
    result.errors.push('FILENAME_EMPTY');
    return result;
  }
  if (filename !== filename.trim()) {
    result.errors.push('FILENAME_SURROUNDING_WHITESPACE');
    return result;
  }
  if (/[\\/]/.test(filename) || filename === '.' || filename === '..') {
    result.errors.push('FILENAME_PATH_COMPONENT');
    return result;
  }
  if (/[\x00-\x1f\x7f]/.test(filename)) {
    result.errors.push('FILENAME_CONTROL_CHAR');
    return result;
  }
  if (!filename.endsWith('.md')) {
    result.errors.push('FILENAME_NOT_MARKDOWN');
    return result;
  }

  result.leadingBrace = filename.startsWith('{');
  if (result.leadingBrace) {
    result.warnings.push('FILENAME_UNBALANCED_LEADING_BRACE');
  }

  const match = LEGACY_FILENAME_RE.exec(filename);
  if (!match) {
    result.errors.push('FILENAME_PATTERN_MISMATCH');
    return result;
  }

  const [, year, kickerOrTopic, separator, topicAfterColon, source] = match;
  result.year = year;
  result.hasColon = Boolean(separator);
  if (result.hasColon) {
    result.kicker = kickerOrTopic.trim();
    result.topic = topicAfterColon.trim();
  } else {
    result.kicker = null;
    result.topic = kickerOrTopic.trim();
  }
  result.source = source.trim();

  if (year !== LEGACY_YEAR) {
    result.errors.push('FILENAME_YEAR_UNEXPECTED');
  }
  if (!result.topic) {
    result.errors.push('FILENAME_TOPIC_EMPTY');
  }
  if (!result.source) {
    result.errors.push('FILENAME_SOURCE_EMPTY');
  }
  if (separator === ASCII_COLON) {
    result.warnings.push('FILENAME_ASCII_COLON');
  }
  if (result.source.includes(FULLWIDTH_COLON) || result.source.includes(ASCII_COLON)) {
    result.warnings.push('FILENAME_SOURCE_CONTAINS_COLON');
  }
  if (result.topic.length > 120) {
    result.warnings.push('FILENAME_TOPIC_TOO_LONG');
  }

  result.ok = result.errors.length === 0;
  if (!result.hasColon) {
    result.warnings.push('FILENAME_NO_KICKER_SEPARATOR');
  }
  return result;
}

/**
 * Extract the leading document title from the first line of a legacy file.
 * Titles are followed by the promo marker "✅" and optional trailing question mark.
 */
export function extractTitle(firstLine) {
  if (typeof firstLine !== 'string') {
    return { raw: '', normalized: '', hasPromoPrefix: false };
  }
  const withoutBom = firstLine.replace(/^\uFEFF/, '');
  const cut = withoutBom.search(/✅/u);
  const raw = (cut === -1 ? withoutBom : withoutBom.slice(0, cut)).trim();
  const normalized = raw
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(/[?？]+$/u, '')
    .trim();
  return {
    raw,
    normalized,
    hasPromoPrefix: cut !== -1,
  };
}

/**
 * Validate raw bytes for UTF-8 encoding, BOM, line endings and control chars.
 * Never throws: decoding failures are reported as issues.
 */
export function validateDocumentBytes(filename, bytes) {
  const issues = [];
  let text = '';
  let encoding = 'utf-8';

  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('validateDocumentBytes expects Uint8Array bytes');
  }
  if (bytes.length === 0) {
    issues.push({ severity: 'error', code: 'FILE_EMPTY' });
    return { filename, text, bytes: 0, encoding, lineEnding: 'none', bom: false, issues };
  }

  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (bom) {
    issues.push({ severity: 'warning', code: 'UTF8_BOM_PRESENT' });
  }

  try {
    text = UTF8_DECODER.decode(bom ? bytes.subarray(3) : bytes);
  } catch {
    encoding = 'invalid-utf8';
    issues.push({ severity: 'error', code: 'INVALID_UTF8' });
    return { filename, text: '', bytes: bytes.length, encoding, lineEnding: 'unknown', bom, issues };
  }

  if (text.includes('\uFFFD')) {
    issues.push({ severity: 'error', code: 'REPLACEMENT_CHARACTER' });
  }

  const crlfCount = (text.match(/\r\n/g) || []).length;
  const lfCount = (text.match(/\n/g) || []).length;
  const bareCrCount = (text.match(/\r(?!\n)/g) || []).length;
  let lineEnding = 'none';
  if (crlfCount > 0 && crlfCount === lfCount && bareCrCount === 0) {
    lineEnding = 'crlf';
    issues.push({ severity: 'warning', code: 'CRLF_LINE_ENDINGS' });
  } else if (lfCount > 0 && crlfCount === 0 && bareCrCount === 0) {
    lineEnding = 'lf';
  } else if (bareCrCount > 0 || (crlfCount > 0 && crlfCount !== lfCount)) {
    lineEnding = 'mixed';
    issues.push({ severity: 'error', code: 'MIXED_LINE_ENDINGS' });
  }

  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(text)) {
    issues.push({ severity: 'error', code: 'CONTROL_CHARACTER' });
  }
  if (!text.trim()) {
    issues.push({ severity: 'error', code: 'CONTENT_EMPTY' });
  }

  return { filename, text, bytes: bytes.length, encoding, lineEnding, bom, issues };
}

/**
 * Produce a deterministic, filesystem-safe canonical slug.
 * CJK characters are preserved (NFC) so slugs stay human-readable; callers
 * must still enforce uniqueness via the content ID / hash suffix.
 */
export function slugify(value, fallbackHash = '') {
  const base = String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
    .replace(/-+$/g, '');
  if (base) {
    return base;
  }
  return fallbackHash ? `doc-${fallbackHash.slice(0, 12)}` : 'untitled';
}

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Analyze one file on disk and return its manifest entry.
 */
export function analyzeFile(root, filename, readFileSync = null) {
  const read = readFileSync || ((p) => fs.readFileSync(p));
  const issues = [];
  const parsed = parseLegacyFilename(filename);
  for (const code of parsed.errors) {
    issues.push({ severity: 'error', code });
  }
  for (const code of parsed.warnings) {
    issues.push({ severity: 'warning', code });
  }

  let bytes;
  try {
    bytes = read(`${root}/${filename}`);
  } catch (error) {
    issues.push({ severity: 'error', code: 'FILE_READ_FAILED', detail: error?.code || 'UNKNOWN' });
    return {
      id: null,
      filename,
      slug: slugify(filename.replace(/\.md$/u, '')),
      title: null,
      normalizedTitle: null,
      kicker: parsed.kicker,
      topic: parsed.topic,
      source: parsed.source,
      hasColon: parsed.hasColon,
      legacyPattern: parsed.hasColon ? 'canonical' : 'colon-less',
      encoding: 'unknown',
      lineEnding: 'none',
      bom: false,
      bytes: 0,
      lines: 0,
      sha256: null,
      structure: { hasPromoHeader: false, hasDigest: false, headlineCount: 0, urlCount: 0 },
      issues,
      status: 'error',
    };
  }

  const validation = validateDocumentBytes(filename, bytes);
  issues.push(...validation.issues);
  const hash = sha256Hex(bytes);
  const lines = validation.text.split(/\r?\n/);
  const titleInfo = extractTitle(lines[0] ?? '');
  const hasPromoHeader = validation.text.includes(MARKERS.promoHeader);
  const hasDigest = validation.text.includes(MARKERS.digestHeader);
  const headlineCount = validation.text.split(MARKERS.headline).length - 1;
  const urlCount = (validation.text.match(/https?:\/\//g) || []).length;

  if (!titleInfo.raw) {
    issues.push({ severity: 'error', code: 'TITLE_MISSING' });
  } else if (titleInfo.raw.length > 120) {
    issues.push({ severity: 'warning', code: 'TITLE_TOO_LONG' });
  }
  if (!titleInfo.hasPromoPrefix) {
    issues.push({ severity: 'warning', code: 'TITLE_PROMO_DELIMITER_MISSING' });
  }
  if (parsed.topic && titleInfo.raw && parsed.topic !== titleInfo.raw) {
    issues.push({ severity: 'warning', code: 'FILENAME_TITLE_MISMATCH' });
  }
  if (!hasPromoHeader) {
    issues.push({ severity: 'warning', code: 'PROMO_HEADER_MISSING' });
  }
  if (!hasDigest) {
    issues.push({ severity: 'warning', code: 'DIGEST_SECTION_MISSING' });
  }
  if (headlineCount === 0) {
    issues.push({ severity: 'warning', code: 'HEADLINE_BLOCK_MISSING' });
  }

  const errors = issues.filter((i) => i.severity === 'error');
  return {
    id: `2026-${hash.slice(0, 12)}`,
    filename,
    slug: slugify(titleInfo.normalized || parsed.topic, hash),
    title: titleInfo.raw,
    normalizedTitle: titleInfo.normalized,
    kicker: parsed.kicker,
    topic: parsed.topic,
    source: parsed.source,
    hasColon: parsed.hasColon,
    legacyPattern: parsed.hasColon ? 'canonical' : 'colon-less',
    encoding: validation.encoding,
    lineEnding: validation.lineEnding,
    bom: validation.bom,
    bytes: validation.bytes,
    lines: lines.length,
    sha256: hash,
    structure: {
      hasPromoHeader,
      hasDigest,
      headlineCount,
      urlCount,
    },
    issues,
    status: errors.length > 0 ? 'error' : issues.length > 0 ? 'warning' : 'clean',
  };
}

/**
 * Scan a directory for legacy Markdown files and compute duplicate groups.
 * @param {string} root directory path
 * @param {{generatedAt?:string, readFileSync?:Function}} options
 */
export function scanRepository(root, options = {}) {
  const fs = options.fs || defaultFs;
  const generatedAt = options.generatedAt || new Date().toISOString();
  let allNames;
  try {
    allNames = fs.readdirSync(root, { withFileTypes: true });
  } catch (error) {
    throw new Error(`Cannot read repository root "${root}": ${error.message}`);
  }

  const filenames = allNames
    .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.md'))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));

  const entries = filenames.map((name) => analyzeFile(root, name, options.readFileSync));

  const groups = new Map();
  const addGroup = (kind, key, entry) => {
    if (!key) return;
    const groupKey = `${kind}:${key}`;
    if (!groups.has(groupKey)) groups.set(groupKey, { kind, key, files: [] });
    groups.get(groupKey).files.push(entry.filename);
  };
  for (const entry of entries) {
    addGroup('normalizedTitle', entry.normalizedTitle, entry);
    addGroup('sha256', entry.sha256, entry);
    addGroup('slug', entry.slug, entry);
    addGroup('id', entry.id, entry);
  }
  const duplicates = [...groups.values()].filter((g) => g.files.length > 1);

  const issueCounts = new Map();
  for (const entry of entries) {
    for (const issue of entry.issues) {
      const key = `${issue.severity}:${issue.code}`;
      issueCounts.set(key, (issueCounts.get(key) || 0) + 1);
    }
  }

  const byStatus = { clean: 0, warning: 0, error: 0 };
  for (const entry of entries) byStatus[entry.status]++;

  const kickers = new Map();
  const sources = new Map();
  let canonicalCount = 0;
  let colonLessCount = 0;
  let totalBytes = 0;
  let totalLines = 0;
  let totalHeadlines = 0;
  for (const entry of entries) {
    if (entry.kicker) kickers.set(entry.kicker, (kickers.get(entry.kicker) || 0) + 1);
    if (entry.source) sources.set(entry.source, (sources.get(entry.source) || 0) + 1);
    if (entry.legacyPattern === 'canonical') canonicalCount++;
    else colonLessCount++;
    totalBytes += entry.bytes;
    totalLines += entry.lines;
    totalHeadlines += entry.structure.headlineCount;
  }

  const topValues = (map) =>
    [...map.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 10)
      .map(([value, count]) => ({ value, count }));

  return {
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    baselineVersion: BASELINE_VERSION,
    milestone: MILESTONE,
    generatedAt,
    root,
    summary: {
      markdownFiles: entries.length,
      totalBytes,
      totalLines,
      totalHeadlines,
      encodings: { 'utf-8': entries.filter((e) => e.encoding === 'utf-8').length },
      lineEndings: {
        crlf: entries.filter((e) => e.lineEnding === 'crlf').length,
        lf: entries.filter((e) => e.lineEnding === 'lf').length,
        mixed: entries.filter((e) => e.lineEnding === 'mixed').length,
        none: entries.filter((e) => e.lineEnding === 'none').length,
      },
      bomFiles: entries.filter((e) => e.bom).length,
      legacyPatterns: { canonical: canonicalCount, 'colon-less': colonLessCount },
      status: byStatus,
      uniqueKickers: kickers.size,
      uniqueSources: sources.size,
      topKickers: topValues(kickers),
      topSources: topValues(sources),
      issueCounts: Object.fromEntries(
        [...issueCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      ),
      duplicateGroups: duplicates.length,
    },
    duplicates,
    entries,
  };
}

export function buildManifest(result) {
  return {
    schemaVersion: result.schemaVersion,
    baselineVersion: result.baselineVersion,
    milestone: result.milestone,
    generatedAt: result.generatedAt,
    root: result.root,
    summary: result.summary,
    duplicates: result.duplicates,
    files: result.entries.map((entry) => ({
      id: entry.id,
      filename: entry.filename,
      slug: entry.slug,
      title: entry.title,
      normalizedTitle: entry.normalizedTitle,
      kicker: entry.kicker,
      topic: entry.topic,
      source: entry.source,
      legacyPattern: entry.legacyPattern,
      encoding: entry.encoding,
      lineEnding: entry.lineEnding,
      bom: entry.bom,
      bytes: entry.bytes,
      lines: entry.lines,
      sha256: entry.sha256,
      structure: entry.structure,
      status: entry.status,
      issues: entry.issues.map((i) => i.code),
    })),
  };
}

/**
 * Compare a stored manifest against a fresh scan result.
 * Returns drift details; empty arrays mean consistent.
 */
export function checkManifest(manifest, fresh) {
  const stored = new Map((manifest.files || []).map((f) => [f.filename, f]));
  const current = new Map(fresh.entries.map((f) => [f.filename, f]));
  const missing = [...stored.keys()].filter((name) => !current.has(name)).sort();
  const added = [...current.keys()].filter((name) => !stored.has(name)).sort();
  const modified = [];
  for (const [name, entry] of stored) {
    const now = current.get(name);
    if (now && now.sha256 !== entry.sha256) modified.push(name);
  }
  return { missing, added, modified, consistent: !missing.length && !added.length && !modified.length };
}

export function renderInventoryMarkdown(result) {
  const s = result.summary;
  const codeBlock = (obj) => '```json\n' + JSON.stringify(obj, null, 2) + '\n```';
  const lines = [
    '# 仓库盘点报告（M1 基线）',
    '',
    `> 基线版本：\`v${BASELINE_VERSION}\` · 生成时间：${result.generatedAt} · 盘点范围：根目录 \`*.md\``,
    '',
    '本报告由 `scripts/inventory/cli.mjs scan` 自动生成，记录原始语料的编码、命名、重复标题与结构现状。',
    '原始文档属于不可信的历史语料，文中外链与推广文本仅作为待清洗数据处理，不应在文档中被激活或传播。',
    '',
    '## 1. 总览',
    '',
    '| 指标 | 数值 |',
    '| --- | ---: |',
    `| Markdown 文件数 | ${s.markdownFiles} |`,
    `| 总字节数 | ${s.totalBytes} |`,
    `| 总行数 | ${s.totalLines} |`,
    `| 有效 UTF-8 文件数 | ${s.encodings['utf-8']} |`,
    `| BOM 文件数 | ${s.bomFiles} |`,
    `| CRLF / LF / 混合 行尾 | ${s.lineEndings.crlf} / ${s.lineEndings.lf} / ${s.lineEndings.mixed} |`,
    `| 规范命名（含全角冒号） | ${s.legacyPatterns.canonical} |`,
    `| 无冒号命名变体 | ${s.legacyPatterns['colon-less']} |`,
    `| 唯一栏目名 / 唯一来源数 | ${s.uniqueKickers} / ${s.uniqueSources} |`,
    `| 重复组数（标题/哈希/slug/ID） | ${s.duplicateGroups} |`,
    `| 状态：clean / warning / error | ${s.status.clean} / ${s.status.warning} / ${s.status.error} |`,
    '',
    '## 2. 校验发现',
    '',
    '| 严重级别 | 规则代码 | 文件数 |',
    '| --- | --- | ---: |',
  ];

  const sortedIssues = Object.entries(s.issueCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [key, count] of sortedIssues) {
    const [severity, code] = key.split(':');
    lines.push(`| ${severity} | \`${code}\` | ${count} |`);
  }
  if (sortedIssues.length === 0) lines.push('| - | 无 | 0 |');

  lines.push('', '## 3. 重复与冲突明细', '');
  if (result.duplicates.length === 0) {
    lines.push('未发现重复标题、重复内容哈希或 slug 冲突。');
  } else {
    lines.push('| 维度 | 键值 | 文件数 | 文件 |', '| --- | --- | ---: | --- |');
    for (const group of result.duplicates) {
      lines.push(`| ${group.kind} | ${group.key} | ${group.files.length} | ${group.files.map((f) => `\`${f}\``).join(', ')} |`);
    }
  }

  lines.push('', '## 4. 高频栏目与来源', '', '### 栏目（Top 10）', '', '| 栏目 | 文件数 |', '| --- | ---: |');
  for (const item of s.topKickers) lines.push(`| ${item.value} | ${item.count} |`);
  lines.push('', '### 来源（Top 10）', '', '| 来源 | 文件数 |', '| --- | ---: |');
  for (const item of s.topSources) lines.push(`| ${item.value} | ${item.count} |`);

  lines.push('', '## 5. 完整文件清单', '', '| # | 文件 | 标题 | 栏目 | 来源 | 命名 | 行尾 | 字节 | 状态 |', '| ---: | --- | --- | --- | --- | --- | --- | ---: | --- |');
  result.entries.forEach((entry, index) => {
    const clean = (v) => String(v ?? '-').replace(/\|/g, '\\|');
    lines.push(
      `| ${index + 1} | \`${clean(entry.filename)}\` | ${clean(entry.title)} | ${clean(entry.kicker || '-')} | ${clean(entry.source || '-')} | ${entry.legacyPattern} | ${entry.lineEnding} | ${entry.bytes} | ${entry.status} |`
    );
  });

  lines.push('', '## 6. 机器可读清单', '', '完整元数据（含 SHA-256、结构计数与问题代码）见 `config/content-manifest.json`。', '', '基线校验摘要：', '', codeBlock({
    baselineVersion: BASELINE_VERSION,
    markdownFiles: s.markdownFiles,
    utf8: s.encodings['utf-8'],
    canonical: s.legacyPatterns.canonical,
    colonLess: s.legacyPatterns['colon-less'],
    duplicateGroups: s.duplicateGroups,
    errorFiles: s.status.error,
  }));
  lines.push('');
  return lines.join('\n');
}
