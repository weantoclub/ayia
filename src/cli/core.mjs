/**
 * Reusable M5 check primitives for local development and CI.
 *
 * Every function accepts `options.fs` so tests and CI harnesses can inject an
 * in-memory filesystem. No function mutates the workspace unless explicitly
 * instructed by `options.apply === true` and `options.dryRun !== true`.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseFrontMatter } from '../core/validation/frontmatter.mjs';
import { loadSchema, validateCorpus, VALIDATION_SCHEMA_VERSION } from '../core/validation/schema.mjs';
import { buildMigrationPlan, MIGRATION_SCHEMA_VERSION } from '../../scripts/migrate-content/core.mjs';
import { buildRedirectConfig, applyPlan, verifyRedirects } from '../../scripts/migrate-content/cli.mjs';
import { injectFrontMatter } from '../../scripts/validate-content/core.mjs';
import { createReport, exitCodeForStatus, toPosix } from './report.mjs';

export const INDEX_SCHEMA_VERSION = '5.0.0';
export const CORE_MILESTONE = 'M5';

export function getFs(options = {}) {
  return options.fs || { readdirSync, readFileSync, existsSync, writeFileSync };
}

export function readJsonIfExists(fs, path, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

export function writeJson(fs, path, data) {
  fs.writeFileSync(path, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

/** Recursively collect canonical content Markdown files in deterministic order. */
export function collectContentDocuments(root, fs = getFs()) {
  const contentRoot = `${toPosix(root).replace(/\/+$/u, '')}/content`;
  const rootPrefix = toPosix(root).replace(/\/+$/u, '') + '/';
  const paths = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith('.md')) paths.push(full);
    }
  };
  walk(contentRoot);
  return paths.map((absolutePath) => ({
    path: toPosix(absolutePath).slice(rootPrefix.length),
    absolutePath,
    document: fs.readFileSync(absolutePath, 'utf8'),
  }));
}

/** List legacy root Markdown files left in the working tree. */
export function collectLegacyDocuments(root, fs = getFs()) {
  try {
    return fs.readdirSync(toPosix(root).replace(/\/+$/u, ''), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'en'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/** Schema + slug validation across the canonical corpus. */
export function checkContentValidation(root, options = {}) {
  const fs = getFs(options);
  const schemaPath = options.schemaPath || resolve(String(root), 'config/content.schema.json');
  const schema = options.schema || loadSchema(schemaPath, fs);
  const documents = collectContentDocuments(root, fs);
  const legacy = collectLegacyDocuments(root, fs);
  const result = validateCorpus(documents.map(({ path, document }) => ({ path, document })), { schema });
  const warnings = legacy.map((name) => ({
    code: 'LEGACY_FILE_REMAINING',
    path: name,
    message: `Legacy root Markdown file not migrated: ${name}`,
  }));
  const checks = [
    { name: 'schema-loaded', ok: true, details: { version: VALIDATION_SCHEMA_VERSION } },
    { name: 'corpus-scanned', ok: true, details: { documents: documents.length } },
    { name: 'frontmatter-schema', ok: result.summary.errors === 0 },
    { name: 'unique-slugs', ok: !result.errors.some((e) => e.code === 'DUPLICATE_SLUG' || e.code === 'INVALID_SLUG') },
    { name: 'legacy-clean', ok: warnings.length === 0 },
  ];
  return {
    checks,
    errors: result.errors,
    warnings,
    documents,
    legacy,
    summary: {
      documents: documents.length,
      validFiles: result.summary.validFiles,
      invalidFiles: result.summary.invalidFiles,
      uniqueSlugs: result.summary.uniqueSlugs,
      errors: result.errors.length,
      legacyFiles: legacy.length,
    },
  };
}

/**
 * Build a deterministic canonical content index. Each record contains path,
 * slug, front matter fields and a SHA-256 digest of the full document.
 */
export function buildContentIndex(root, options = {}) {
  const fs = getFs(options);
  const documents = collectContentDocuments(root, fs);
  const entries = documents.map(({ path, document }) => {
    const parsed = parseFrontMatter(document);
    const slug = path.split('/').pop().replace(/\.md$/u, '');
    const warnings = [];
    if (!parsed.ok) warnings.push(...parsed.errors);
    return {
      path,
      slug,
      sha256: createHash('sha256').update(document, 'utf8').digest('hex'),
      metadata: parsed.ok ? parsed.data : null,
      ...(warnings.length ? { warnings } : {}),
    };
  });
  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    milestone: CORE_MILESTONE,
    root: toPosix(root),
    generatedAt: options.timestamp || '2026-09-26T00:00:00.000Z',
    summary: {
      documents: entries.length,
      validMetadata: entries.filter((e) => e.metadata != null).length,
      themes: Object.fromEntries(
        [...new Set(entries.map((e) => e.metadata?.theme).filter(Boolean))].sort().map((theme) => [
          theme,
          entries.filter((e) => e.metadata?.theme === theme).length,
        ])
      ),
    },
    documents: entries,
  };
}

/** Compare two content indexes and return deterministic drift lists. */
export function compareContentIndexes(baseline, current) {
  const before = new Map((baseline?.documents || []).map((entry) => [entry.path, entry]));
  const after = new Map((current.documents || []).map((entry) => [entry.path, entry]));
  const added = [];
  const removed = [];
  const modified = [];
  for (const [path, entry] of after) {
    if (!before.has(path)) added.push(path);
    else if (before.get(path).sha256 !== entry.sha256) modified.push(path);
  }
  for (const path of before.keys()) {
    if (!after.has(path)) removed.push(path);
  }
  const sorted = [added, removed, modified].map((list) => list.sort((a, b) => a.localeCompare(b, 'en')));
  return {
    added: sorted[0],
    removed: sorted[1],
    modified: sorted[2],
    consistent: sorted.every((list) => list.length === 0),
  };
}

/** Render a compact Markdown index for humans reviewing the corpus. */
export function renderContentIndexMarkdown(index) {
  const lines = [
    '# Canonical Content Index',
    '',
    `- Generated: ${index.generatedAt}`,
    `- Documents: ${index.summary.documents}`,
    '',
    '| Path | Title | Theme | Status |',
    '| --- | --- | --- | --- |',
  ];
  for (const entry of index.documents) {
    const meta = entry.metadata || {};
    lines.push(`| ${entry.path} | ${meta.title || ''} | ${meta.theme || ''} | ${meta.status || ''} |`);
  }
  return lines.join('\n') + '\n';
}

/** Build or verify the canonical content index. */
export function checkContentIndex(root, options = {}) {
  const fs = getFs(options);
  const current = buildContentIndex(root, { ...options, fs });
  const indexPath = options.indexPath;
  const errors = [];
  const warnings = [];
  let drift = { added: [], removed: [], modified: [], consistent: true };
  let checkMode = 'build';

  if (options.check && indexPath) {
    checkMode = 'verify';
    const baseline = readJsonIfExists(fs, indexPath, null);
    if (!baseline) {
      errors.push({ code: 'INDEX_MISSING', path: toPosix(indexPath), message: `Stored index not found: ${toPosix(indexPath)}` });
    } else {
      drift = compareContentIndexes(baseline, current);
      for (const path of drift.added) errors.push({ code: 'INDEX_FILE_ADDED', path, message: `Document missing from stored index: ${path}` });
      for (const path of drift.removed) errors.push({ code: 'INDEX_FILE_REMOVED', path, message: `Document no longer present: ${path}` });
      for (const path of drift.modified) errors.push({ code: 'INDEX_FILE_MODIFIED', path, message: `Document hash changed: ${path}` });
    }
  }
  for (const entry of current.documents) {
    if (entry.warnings?.length) {
      errors.push({ code: 'INDEX_METADATA_INVALID', path: entry.path, message: entry.warnings.join(', ') });
    }
  }

  const checks = [
    { name: 'index-documents', ok: true, details: { documents: current.summary.documents } },
    { name: 'index-metadata', ok: !errors.some((e) => e.code === 'INDEX_METADATA_INVALID') },
    { name: 'index-drift', ok: drift.consistent },
  ];
  return {
    index: current,
    checks,
    errors,
    warnings,
    drift,
    summary: {
      documents: current.summary.documents,
      validMetadata: current.summary.validMetadata,
      added: drift.added.length,
      removed: drift.removed.length,
      modified: drift.modified.length,
      mode: checkMode,
    },
  };
}

/** Plan (and optionally apply) migration of remaining legacy files. */
export function checkMigration(root, options = {}) {
  const fs = getFs(options);
  const redirectsPath = options.redirectsPath || resolve(String(root), 'config/path-redirects.json');
  const manifestPath = options.manifestPath || resolve(String(root), 'config/content-manifest.json');
  const existing = readJsonIfExists(fs, redirectsPath, {});
  const manifest = readJsonIfExists(fs, manifestPath, null);
  const plan = buildMigrationPlan({ root: String(root), fs, redirects: existing });
  const errors = plan.errors.map((error) => ({
    code: error.reason || 'MIGRATION_PLAN_ERROR',
    path: error.sourcePath,
    message: error.message || error.reason || 'Migration planning failed',
  }));

  let applied = { moved: 0, failures: [] };
  let config = buildRedirectConfig(plan, existing);
  if (options.apply && !options.dryRun) {
    applied = applyPlan(plan, fs);
    for (const failure of applied.failures) {
      errors.push({ code: failure.reason, path: failure.sourcePath, message: `${failure.sourcePath}: ${failure.reason}` });
    }
    config = buildRedirectConfig(plan, existing);
    writeJson(fs, redirectsPath, config);
  }

  const verification = verifyRedirects(root, config, fs, manifest);
  for (const item of verification.missingTargets) {
    errors.push({ code: 'REDIRECT_MISSING_TARGET', path: item.from, message: `${item.from} -> ${item.to} does not exist` });
  }
  for (const item of verification.unsafeTargets) {
    errors.push({ code: 'REDIRECT_UNSAFE_TARGET', path: item.from, message: `${item.from} -> ${item.to} is not a safe content path` });
  }
  for (const item of verification.hashMismatches) {
    errors.push({ code: 'REDIRECT_HASH_MISMATCH', path: item.from, message: `${item.from} -> ${item.to} content hash differs from manifest` });
  }
  for (const item of verification.unmappedLegacy) {
    errors.push({ code: 'REDIRECT_UNMAPPED_LEGACY', path: item, message: `No redirect configured for ${item}` });
  }

  const checks = [
    { name: 'migration-plan', ok: plan.errors.length === 0, details: { operations: plan.operations.length, skipped: plan.skipped.length } },
    { name: 'redirect-targets', ok: verification.missingTargets.length === 0 && verification.unsafeTargets.length === 0 },
    { name: 'redirect-integrity', ok: verification.hashMismatches.length === 0 && verification.unmappedLegacy.length === 0 },
  ];
  return {
    plan,
    applied,
    config,
    checks,
    errors,
    warnings: [],
    summary: {
      planned: plan.operations.length,
      moved: applied.moved,
      skipped: plan.skipped.length,
      redirects: Object.keys(config.redirects || {}).length,
      errors: errors.length,
      applied: Boolean(options.apply && !options.dryRun),
    },
  };
}

/** Inspect and optionally refresh front matter for all canonical documents. */
export function checkFrontMatterFix(root, options = {}) {
  const fs = getFs(options);
  const documents = collectContentDocuments(root, fs);
  const errors = [];
  const warnings = [];
  const changes = [];
  let unchanged = 0;

  for (const entry of documents) {
    const outcome = injectFrontMatter(entry.document, entry.path, {
      force: options.force === true,
      overrides: options.overrides,
    });
    if (!outcome.ok) {
      errors.push({ code: outcome.reason || 'FRONT_MATTER_FIX_FAILED', path: entry.path, message: `${entry.path}: ${outcome.reason}` });
      continue;
    }
    if (outcome.changed) {
      changes.push({ path: entry.path, document: outcome.document, metadata: outcome.metadata });
      if (!options.dryRun && options.apply !== false) {
        fs.writeFileSync(entry.absolutePath, outcome.document, 'utf8');
      }
    } else {
      unchanged++;
    }
  }

  const checks = [
    { name: 'frontmatter-parseable', ok: !errors.some((e) => e.code !== 'INVALID_CONTENT_PATH') },
    { name: 'frontmatter-checksums', ok: errors.length === 0 },
  ];
  return {
    changes,
    checks,
    errors,
    warnings,
    summary: {
      documents: documents.length,
      changed: changes.length,
      unchanged,
      errors: errors.length,
      dryRun: Boolean(options.dryRun),
    },
  };
}

/** Aggregate all checks into one machine-readable CI report. */
export function buildFullReport(root, options = {}) {
  const fs = getFs(options);
  const validation = checkContentValidation(root, { ...options, fs });
  const index = checkContentIndex(root, { ...options, fs });
  const migration = checkMigration(root, { ...options, fs });
  const errors = [...validation.errors, ...index.errors, ...migration.errors];
  const warnings = [...validation.warnings, ...index.warnings, ...migration.warnings];
  const report = createReport({
    command: options.command || 'report',
    root,
    dryRun: options.dryRun,
    strict: options.strict,
    maxErrors: options.maxErrors ?? 0,
    timestamp: options.timestamp,
    checks: [...validation.checks, ...index.checks, ...migration.checks],
    errors,
    warnings,
    summary: {
      ...validation.summary,
      indexDocuments: index.summary.documents,
      redirects: migration.summary.redirects,
      plannedMigrations: migration.summary.planned,
      checks: validation.checks.length + index.checks.length + migration.checks.length,
      errors: errors.length,
      warnings: warnings.length,
    },
  });
  return { report, validation, index, migration, exitCode: exitCodeForStatus(report.status) };
}
