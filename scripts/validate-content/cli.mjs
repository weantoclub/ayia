#!/usr/bin/env node
/**
 * Content schema validation CLI (M3).
 *
 *   node scripts/validate-content/cli.mjs validate   # validate all articles against schema
 *   node scripts/validate-content/cli.mjs inject     # add/refresh YAML front matter
 *   node scripts/validate-content/cli.mjs summary    # print one-line corpus status
 *
 * All commands accept --root=<dir> for testing against a sandbox directory.
 */
import * as nodeFs from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSchema, validateCorpus, validateDocument, VALIDATION_SCHEMA_VERSION } from '../../src/core/validation/schema.mjs';
import { injectFrontMatter, MILESTONE } from './core.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
export const DEFAULT_SCHEMA_PATH = resolve(REPO_ROOT, 'config/content.schema.json');
const COMMANDS = new Set(['validate', 'inject', 'summary']);

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      options[arg.slice(2, eq === -1 ? arg.length : eq)] = eq === -1 ? true : arg.slice(eq + 1);
    } else {
      positional.push(arg);
    }
  }
  return { command: positional[0] || 'validate', options, extra: positional.slice(1) };
}

/** Recursively collect canonical content/*.md files in deterministic order. */
export function collectDocuments(root, fs = nodeFs) {
  const contentRoot = resolve(root, 'content');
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
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        paths.push(full);
      }
    }
  };
  walk(contentRoot);
  return paths;
}

function toRelative(root, absolutePath) {
  const normalizedRoot = String(root).replace(/\\/gu, '/').replace(/\/+$/u, '');
  return String(absolutePath).replace(/\\/gu, '/').slice(normalizedRoot.length + 1);
}

export function run(argv = process.argv.slice(2), io = {}) {
  const log = io.log || ((msg) => console.log(msg));
  const error = io.error || ((msg) => console.error(msg));
  const fs = io.fs || nodeFs;
  const { command, options, extra } = parseArgs(argv);
  if (!COMMANDS.has(command)) {
    error(`Unknown command "${command}". Expected one of: ${[...COMMANDS].join(', ')}`);
    return 2;
  }
  if (extra.length > 0) {
    error(`Unexpected arguments: ${extra.join(' ')}`);
    return 2;
  }

  const root = options.root ? resolve(String(options.root)) : REPO_ROOT;
  const schemaPath = options.schema ? resolve(String(options.schema)) : DEFAULT_SCHEMA_PATH;

  try {
    const schema = loadSchema(schemaPath, fs);
    const paths = collectDocuments(root, fs);
    const documents = paths.map((p) => ({
      path: toRelative(root, p),
      document: fs.readFileSync(p, 'utf8'),
    }));

    if (command === 'inject') {
      let changed = 0;
      let unchanged = 0;
      const failures = [];
      for (const entry of documents) {
        const outcome = injectFrontMatter(entry.document, entry.path, { force: options.force === true });
        if (!outcome.ok) {
          failures.push({ path: entry.path, reason: outcome.reason });
          continue;
        }
        if (outcome.changed) {
          fs.writeFileSync(resolve(root, entry.path), outcome.document, 'utf8');
          changed++;
        } else {
          unchanged++;
        }
      }
      log(`Front matter: ${changed} updated, ${unchanged} unchanged, ${failures.length} failed (${documents.length} documents).`);
      for (const failure of failures.slice(0, 10)) error(`  ! ${failure.path}: ${failure.reason}`);
      if (failures.length > 0) return 1;
      const check = validateCorpus(documents.map((entry) => ({
        path: entry.path,
        document: injectFrontMatter(entry.document, entry.path).document,
      })), { schema });
      return check.ok ? 0 : 1;
    }

    const result = validateCorpus(documents, { schema });
    if (command === 'summary') {
      log(
        `v${VALIDATION_SCHEMA_VERSION} (${MILESTONE}): ${result.summary.documents} documents, ` +
        `${result.summary.validFiles} valid, ${result.summary.invalidFiles} invalid, ` +
        `${result.summary.uniqueSlugs} unique slugs, ${result.summary.errors} errors`
      );
      return result.ok ? 0 : 1;
    }

    if (result.ok) {
      log(`Valid ${result.summary.documents} documents against ${schemaPath} (${result.summary.uniqueSlugs} unique slugs).`);
      return 0;
    }
    error(`Validation failed: ${result.summary.invalidFiles} invalid files, ${result.summary.errors} errors:`);
    for (const err of result.errors.slice(0, 30)) {
      error(`  ! ${err.path || '<document>'}: ${err.code} ${err.message}`);
    }
    if (result.errors.length > 30) error(`  ... and ${result.errors.length - 30} more errors`);
    return 1;
  } catch (err) {
    error(`Content validation failed: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = run();
}
