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
