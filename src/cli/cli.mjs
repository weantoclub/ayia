#!/usr/bin/env node
/**
 * Unified Ayia content CLI (M5).
 *
 * Commands: validate, migrate, index, report, fix-frontmatter
 * Flags: --dry-run, --strict, --check, --force, --root=<dir>, --config=<yaml>,
 *        --report-dir=<dir>, --out=<file>, --max-errors=<n>, --quiet, --no-report
 *
 * Writes a machine-readable JSON report for every command unless --no-report
 * or --dry-run is given. Exit code is 0 for pass/dry-run and 1 for fail.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI_VERSION, formatUsage, parseCliArgs } from './args.mjs';
import { loadCliConfig, configBoolean, configInteger, configPath, configString, resolveConfiguredPath } from './config.mjs';
import {
  checkContentIndex,
  checkContentValidation,
  checkFrontMatterFix,
  checkMigration,
  buildFullReport,
  renderContentIndexMarkdown,
} from './core.mjs';
import { createReport, exitCodeForStatus, formatReportText, renderReportMarkdown, toPosix, writeReport, writeTextFile } from './report.mjs';

const SCRIPT_DIR = toPosix(fileURLToPath(new URL('.', import.meta.url))).replace(/\/+$/u, '');
export const REPO_ROOT = resolve(SCRIPT_DIR, '../..');

export const COMMANDS = Object.freeze({
  validate: { description: 'Validate canonical front matter, slugs and redirects against the schema.' },
  migrate: { description: 'Plan or apply legacy file migration with redirect integrity checks.' },
  index: { description: 'Build or verify the deterministic canonical content index.' },
  report: { description: 'Run all checks and emit a machine-readable CI report.' },
  'fix-frontmatter': { description: 'Inspect or refresh front matter checksums and derived fields.' },
});

/** Resolve effective settings from CLI flags and config/cli.yaml. */
