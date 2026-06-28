/**
 * Content migration core for M2.
 *
 * Pure planning / validation / redirect helpers. No filesystem mutation happens
 * in this module; all IO is delegated to plan/migrate entry points via an
 * injectable filesystem adapter so the logic can be unit-tested in isolation.
 */
import { createHash } from 'node:crypto';
import { parseLegacyFilename, slugify, INVENTORY_SCHEMA_VERSION } from '../inventory/core.mjs';

export const MIGRATION_SCHEMA_VERSION = '2.0.0';
export const MILESTONE = 'M2';
export const DEFAULT_YEAR = '2026';
export const CONTENT_ROOT = 'content';
export const REDIRECT_CONFIG_PATH = 'config/path-redirects.json';
export const LEGACY_MANIFEST_PATH = 'config/content-manifest.json';

/** Deterministic theme taxonomy derived from the article topic. */
export const THEMES = Object.freeze([
  { id: 'plan', label: '计划与导师', patterns: [/计划|导师|人工带|一对一|聊天室|回血|上岸|必中|稳赚|带投注|带计划|翻倍/u] },
  { id: 'odds', label: '大小单双玩法', patterns: [/大小|单双|和值|倍投|打法|公式|口诀|走势|规律|技巧|买法|玩法|怎么玩|技巧方法/u] },
  { id: 'platform', label: '平台与入口', patterns: [/平台|app|下载|注册|官网|开户|网址|大厅|网站|下载安装|官方/u] },
  { id: 'fast3', label: '快3彩种', patterns: [/快3|一分|一分彩|五分|10分|极速|彩神|大发|分分彩/u] },
  { id: 'analysis', label: '走势与预测', patterns: [/预测|分析|连出|连开|长龙|概率|数据|走势图|布局|一期|三期|期必中/u] },
]);

export const DEFAULT_THEME = 'other';
export const DEFAULT_THEME_LABEL = '综合资讯';

/** Source bucket derived from the trailing `-<source>` segment. */
export const SOURCE_GROUPS = Object.freeze({
  portal: '门户资讯',
  finance: '财经媒体',
  social: '社区平台',
  video: '视频与内容',
  search: '搜索与工具',
  other: '其他来源',
});

const PORTAL_PREFIXES = ['凤凰', '搜狐', '新浪', '网易', '腾讯', '央视', '头条', '澎湃', '界面', '百度', '阿里', '必应', '谷歌', '雅虎', '36氪', '虎嗅', '本地', '国际', '全球', '海外', '经济', '财经', '金融', '证券', '资本', '市场', '投资', '商业'];
const SOCIAL_PREFIXES = ['知乎', '豆瓣', '虎扑', '小红书', '快手', '抖音', '哔哩', '脉脉', '得物', '即刻', '微博', '贴吧'];
const VIDEO_PREFIXES = ['优酷', '爱奇艺', '芒果', '西瓜', '土豆', '视频', '直播'];
const SEARCH_PREFIXES = ['搜狗', '360', '搜狗', '必应'];

/** Filesystem/slug unsafe characters that must never leak into a path. */
const UNSAFE_PATH_CHARS = /[\x00-\x1f\x7f<>:"\\|?*]/u;

export function classifyTheme(topic, source = '') {
  const text = `${topic ?? ''} ${source ?? ''}`;
  for (const theme of THEMES) {
    if (theme.patterns.some((pattern) => pattern.test(text))) {
      return { id: theme.id, label: theme.label };
    }
  }
  return { id: DEFAULT_THEME, label: DEFAULT_THEME_LABEL };
}

export function classifySourceGroup(source) {
  const value = String(source ?? '').trim();
  if (!value) return SOURCE_GROUPS.other;
  if (SEARCH_PREFIXES.some((p) => value.startsWith(p))) return SOURCE_GROUPS.search;
  if (SOCIAL_PREFIXES.some((p) => value.startsWith(p))) return SOURCE_GROUPS.social;
  if (VIDEO_PREFIXES.some((p) => value.startsWith(p))) return SOURCE_GROUPS.video;
  if (PORTAL_PREFIXES.some((p) => value.startsWith(p)) || /财经|金融|投资|证券|基金|股票|汇市|期货|地产|时报|日报|晚报|快报|号外|观察|资讯|新闻|中年|青年/u.test(value)) {
    return SOURCE_GROUPS.finance;
  }
  return SOURCE_GROUPS.portal;
}

/**
 * Turn a free-form source label into a safe path segment.
 * Returns null when nothing usable remains.
 */
export function normalizeSourceSegment(source) {
  if (typeof source !== 'string') return null;
  const cleaned = source
    .normalize('NFC')
    .replace(/[：:]/gu, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 40)
    .replace(/-+$/gu, '');
  return cleaned || null;
}

/**
 * Build a deterministic content slug from parsed metadata + content hash.
 * The short hash suffix guarantees uniqueness even for duplicate titles.
 */
export function buildContentSlug(parsed, sha256) {
  const hash = String(sha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{12,64}$/u.test(hash)) {
    throw new Error(`Invalid SHA-256 hash for slug: ${String(sha256).slice(0, 40)}`);
  }
  const shortHash = hash.slice(0, 8);
  const topicPart = slugify(parsed?.topic || '', shortHash);
  const sourcePart = normalizeSourceSegment(parsed?.source);
  const base = sourcePart ? `${topicPart}-${sourcePart}` : topicPart;
  return `${base.slice(0, 96)}-${shortHash}`;
}

/** Validate a relative path segment against traversal and reserved names. */
export function isSafePathSegment(segment) {
  if (typeof segment !== 'string' || !segment || segment !== segment.trim()) return false;
  if (segment === '.' || segment === '..') return false;
  if (/[\\/]/u.test(segment) || UNSAFE_PATH_CHARS.test(segment)) return false;
  if (/^[a-zA-Z]:$/u.test(segment)) return false;
  return true;
}

/** Validate a repo-relative destination path. */
export function isSafeRelativePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath) return false;
  const parts = relativePath.split('/');
  if (parts.some((p) => !isSafePathSegment(p))) return false;
  return true;
}

/**
 * Compute the destination path for one legacy file.
 *
 * Layout: content/<year>/<theme>/<source-group>/<slug>.md
 * @returns {{ok:boolean, relativePath?:string, parts?:object, error?:string}}
 */
export function buildDestination(parsed, sha256, year = DEFAULT_YEAR) {
  if (!parsed || parsed.ok !== true || !parsed.topic || !parsed.source) {
    return { ok: false, error: 'INVALID_LEGACY_METADATA' };
  }
  if (!/^\d{4}$/u.test(String(year))) {
    return { ok: false, error: 'INVALID_YEAR' };
  }
  try {
    const slug = buildContentSlug(parsed, sha256);
    const theme = classifyTheme(parsed.topic, parsed.source);
    const group = classifySourceGroup(parsed.source);
    const parts = { year: String(year), theme: theme.id, themeLabel: theme.label, sourceGroup: group, source: parsed.source, slug };
    const relativePath = [CONTENT_ROOT, parts.year, parts.theme, group, `${slug}.md`].join('/');
    if (!isSafeRelativePath(relativePath)) {
      return { ok: false, error: 'UNSAFE_DESTINATION_PATH' };
    }
    return { ok: true, relativePath, parts };
  } catch {
    return { ok: false, error: 'INVALID_HASH' };
  }
}

/**
 * Tolerant fallback parser for legacy files with malformed year prefixes
 * (e.g. "{202秒懂实战版：大小倍投公式-凤凰园艺.md"). M1 inventory intentionally
 * flags these as errors; migration recovers them so no root article is stranded.
 */
export function recoverLegacyFilename(filename, defaultYear = DEFAULT_YEAR) {
  if (typeof filename !== 'string' || !filename.endsWith('.md')) return null;
  const body = filename.replace(/^\{/u, '').replace(/\.md$/u, '');
  const colonMatch = /^([^：:]*)([：:])(.+)$/u.exec(body);
  const head = colonMatch ? colonMatch[1] : body;
  const tail = colonMatch ? colonMatch[3] : body;
  const dashIndex = tail.lastIndexOf('-');
  if (dashIndex <= 0) return null;
  const topic = (colonMatch ? tail.slice(0, dashIndex) : head.slice(0, dashIndex)).trim();
  const source = tail.slice(dashIndex + 1).trim();
  if (!topic || !source || /[\\/]/u.test(`${topic}${source}`)) return null;
  const yearMatch = /^(\d{4})/u.exec(head);
  const year = yearMatch ? yearMatch[1] : defaultYear;
  const kicker = head.replace(/^\d{4}/u, '').trim() || null;
  return {
    ok: true,
    filename,
    year,
    kicker,
    topic,
    source,
    hasColon: Boolean(colonMatch),
    leadingBrace: filename.startsWith('{'),
    errors: [],
    warnings: ['FILENAME_RECOVERED'],
  };
}

/** Parse with strict M1 rules, falling back to tolerant recovery. */
export function parseForMigration(filename, defaultYear = DEFAULT_YEAR) {
  const strict = parseLegacyFilename(filename);
  if (strict.ok) return { parsed: strict, recovered: false };
  const recovered = recoverLegacyFilename(filename, defaultYear);
  if (recovered) return { parsed: recovered, recovered: true };
  return { parsed: strict, recovered: false };
}

/** Legacy path as recorded in the M1 manifest/redirect table. */
export function legacyPath(filename) {
  return `legacy/${filename}`;
}

/** Convert a Windows/Unix absolute path into a normalized repo-relative POSIX path. */
export function toRelativePath(root, absolutePath) {
  const normalizedRoot = String(root).replace(/\\/gu, '/').replace(/\/+$/u, '');
  const normalizedPath = String(absolutePath).replace(/\\/gu, '/');
  if (!normalizedPath.startsWith(`${normalizedRoot}/`)) {
    throw new Error(`Path "${absolutePath}" is outside root "${root}"`);
  }
  return normalizedPath.slice(normalizedRoot.length + 1);
}

/**
 * Resolve a legacy filename or legacy/ path using a redirect map.
 * Returns null when no mapping exists.
 */
export function resolveRedirect(redirects, input) {
  if (!redirects || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const candidates = [trimmed];
  if (trimmed.startsWith('legacy/')) {
    candidates.push(trimmed.slice('legacy/'.length));
  } else if (!trimmed.startsWith(`${CONTENT_ROOT}/`)) {
    candidates.push(`legacy/${trimmed}`);
  }
  const entries = redirects.redirects || redirects;
  for (const candidate of candidates) {
    if (Object.prototype.hasOwnProperty.call(entries, candidate)) {
      return entries[candidate];
    }
  }
  return null;
}

/**
 * Build idempotent migration plan.
 *
 * @param {object} options
 * @param {string} options.root repository root
 * @param {object} [options.fs] injectable fs with readdirSync/readFileSync/existsSync
 * @param {object} [options.redirects] existing redirects config
 * @param {string} [options.year] target year
 * @param {(msg:string)=>void} [options.log]
 */
export function buildMigrationPlan(options) {
  const root = String(options?.root ?? '').replace(/\\/gu, '/').replace(/\/+$/u, '');
  if (!root) throw new Error('Migration root is required');
  const fs = options.fs;
  if (!fs || typeof fs.readdirSync !== 'function' || typeof fs.readFileSync !== 'function') {
    throw new TypeError('buildMigrationPlan requires an fs adapter');
  }

  const year = options.year || DEFAULT_YEAR;
  const legacyDir = `${root}/legacy`;
  let rootEntries = [];
  try {
    rootEntries = fs.readdirSync(root, { withFileTypes: true });
  } catch (error) {
    throw new Error(`Cannot read root "${root}": ${error.message}`);
  }

  let legacyEntries = [];
  if (typeof fs.existsSync === 'function' ? fs.existsSync(legacyDir) : true) {
    try {
      legacyEntries = fs.readdirSync(legacyDir, { withFileTypes: true })
        .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.md'))
        .map((d) => ({ ...d, name: `legacy/${d.name}`, fromLegacyDir: true }));
    } catch (error) {
      throw new Error(`Cannot read legacy directory "${legacyDir}": ${error.message}`);
    }
  }

  const candidates = [
    ...rootEntries.filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.md')).map((d) => ({ ...d, fromLegacyDir: false })),
    ...legacyEntries,
  ].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));

  const knownRedirects = options.redirects || {};
  const operations = [];
  const redirects = {};
  const destinationOwners = new Map();
  const skipped = [];
  const errors = [];

  for (const candidate of candidates) {
    const sourcePath = candidate.name;
    const basename = sourcePath.split('/').pop();
    const { parsed, recovered } = parseForMigration(basename, year);
    if (!parsed.ok) {
      errors.push({ sourcePath, reason: parsed.errors.join(', ') || 'PARSE_FAILED' });
      continue;
    }

    let bytes;
    try {
      bytes = fs.readFileSync(`${root}/${sourcePath}`);
    } catch (error) {
      errors.push({ sourcePath, reason: `READ_FAILED:${error.code || 'UNKNOWN'}` });
      continue;
    }
    if (!(bytes instanceof Uint8Array)) {
      errors.push({ sourcePath, reason: 'INVALID_BYTES' });
      continue;
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const destination = buildDestination(parsed, sha256, parsed.year || year);
    if (!destination.ok) {
      errors.push({ sourcePath, reason: destination.error });
      continue;
    }

    const existingTarget = resolveRedirect(knownRedirects, sourcePath);
    if (existingTarget) {
      if (existingTarget !== destination.relativePath) {
        errors.push({ sourcePath, reason: 'REDIRECT_TARGET_CONFLICT', expected: destination.relativePath, actual: existingTarget });
        continue;
      }
      skipped.push({ sourcePath, destination: destination.relativePath, reason: 'ALREADY_MIGRATED' });
    } else {
      const owner = destinationOwners.get(destination.relativePath);
      if (owner) {
        errors.push({ sourcePath, reason: 'DESTINATION_COLLISION', collidesWith: owner });
        continue;
      }
      destinationOwners.set(destination.relativePath, sourcePath);
      operations.push({
        sourcePath,
        destination: destination.relativePath,
        sha256,
        slug: destination.parts.slug,
        theme: destination.parts.theme,
        sourceGroup: destination.parts.sourceGroup,
        source: destination.parts.source,
        title: parsed.topic,
        recovered,
      });
    }

    redirects[legacyPath(basename)] = destination.relativePath;
    if (sourcePath !== legacyPath(basename)) {
      redirects[sourcePath] = destination.relativePath;
    }
  }

  const sortedRedirects = Object.fromEntries(Object.keys(redirects).sort().map((k) => [k, redirects[k]]));
  return {
    schemaVersion: MIGRATION_SCHEMA_VERSION,
    milestone: MILESTONE,
    year,
    root,
    operations,
    skipped,
    errors,
    redirects: sortedRedirects,
    summary: {
      candidates: candidates.length,
      toMove: operations.length,
      alreadyMigrated: skipped.length,
      failed: errors.length,
      redirectCount: Object.keys(sortedRedirects).length,
    },
  };
}
