#!/usr/bin/env node
/**
 * Inventory CLI for the legacy 2026 Markdown corpus.
 *
 *   node scripts/inventory/cli.mjs scan    # regenerate manifest + inventory report
 *   node scripts/inventory/cli.mjs check   # verify working tree against manifest
 *   node scripts/inventory/cli.mjs summary # print one-line baseline summary
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, checkManifest, INVENTORY_SCHEMA_VERSION, renderInventoryMarkdown, scanRepository } from './core.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
export const MANIFEST_PATH = resolve(REPO_ROOT, 'config/content-manifest.json');
export const INVENTORY_PATH = resolve(REPO_ROOT, 'docs/repository-inventory.md');

const COMMANDS = new Set(['scan', 'check', 'summary']);

export function run(argv = process.argv.slice(2), io = {}) {
  const log = io.log || ((msg) => console.log(msg));
  const error = io.error || ((msg) => console.error(msg));
  const command = argv[0] || 'summary';
  if (!COMMANDS.has(command)) {
    error(`Unknown command "${command}". Expected one of: ${[...COMMANDS].join(', ')}`);
    return 2;
  }
  if (argv.length > 1) {
    error(`Unexpected arguments: ${argv.slice(1).join(' ')}`);
    return 2;
  }

  try {
    const result = scanRepository(REPO_ROOT, {
      generatedAt: command === 'check' ? undefined : '2026-06-27T00:00:00.000Z',
    });
    const manifest = buildManifest(result);

    if (command === 'summary') {
      const s = result.summary;
      log(
        `v${result.baselineVersion}: ${s.markdownFiles} files, ` +
        `${s.encodings['utf-8']} UTF-8, ${s.lineEndings.crlf} CRLF, ` +
        `${s.legacyPatterns.canonical} canonical / ${s.legacyPatterns['colon-less']} colon-less, ` +
        `${s.duplicateGroups} duplicate groups, ${s.status.error} errors`
      );
      return 0;
    }

    if (command === 'check') {
      const stored = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
      if (stored.schemaVersion !== INVENTORY_SCHEMA_VERSION) {
        error(`Manifest schema version mismatch: stored=${stored.schemaVersion}, expected=${INVENTORY_SCHEMA_VERSION}`);
        return 1;
      }
      const drift = checkManifest(stored, result);
      if (!drift.consistent) {
        error(`Manifest drift detected: missing=${drift.missing.length}, added=${drift.added.length}, modified=${drift.modified.length}`);
        for (const f of drift.missing.slice(0, 10)) error(`  - missing: ${f}`);
        for (const f of drift.added.slice(0, 10)) error(`  + added: ${f}`);
        for (const f of drift.modified.slice(0, 10)) error(`  ~ modified: ${f}`);
        return 1;
      }
      log(`Manifest consistent (${result.entries.length} files, v${result.baselineVersion}).`);
      return 0;
    }

    writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    writeFileSync(INVENTORY_PATH, renderInventoryMarkdown(result), 'utf8');
    log(`Wrote ${MANIFEST_PATH} and ${INVENTORY_PATH} (${result.entries.length} files).`);
    return 0;
  } catch (err) {
    error(`Inventory ${command} failed: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = run();
}
