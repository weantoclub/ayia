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
