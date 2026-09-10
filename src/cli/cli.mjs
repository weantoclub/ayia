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
export function resolveSettings(argv, io = {}) {
  const parsed = parseCliArgs(argv);
  const root = parsed.options.root ? resolve(String(parsed.options.root)) : REPO_ROOT;
  const configFile = parsed.options.config ? resolve(String(parsed.options.config)) : configPath(root);
  const config = loadCliConfig(configFile, io.fs || {});
  const defaults = (key, fallback) => configString(config, `defaults.${key}`, fallback);
  const options = parsed.options;

  const strict = options.strict !== undefined ? options.strict : (options.command === 'report' || options.command === 'validate'
    ? configBoolean(config, 'ci.strict', false)
    : false);
  const reportDir = options['report-dir'] ? resolve(String(options['report-dir'])) : resolveConfiguredPath(root, defaults('report_dir', 'reports'));
  const schemaPath = options.schema ? resolve(String(options.schema)) : resolveConfiguredPath(root, defaults('schema', 'config/content.schema.json'));
  const redirectsPath = options.redirects ? resolve(String(options.redirects)) : resolveConfiguredPath(root, defaults('redirects', 'config/path-redirects.json'));
  const manifestPath = options.manifest ? resolve(String(options.manifest)) : resolveConfiguredPath(root, defaults('manifest', 'config/content-manifest.json'));
  const indexPath = resolveConfiguredPath(root, defaults('index', 'reports/content-index.json'));
  const maxErrors = options['max-errors'] !== undefined
    ? options['max-errors']
    : configInteger(config, 'strict.max_errors', 0);

  return {
    ...parsed,
    root,
    config,
    configFile,
    settings: {
      root,
      config,
      strict,
      dryRun: Boolean(options['dry-run']),
      force: Boolean(options.force),
      check: Boolean(options.check),
      quiet: Boolean(options.quiet),
      noReport: Boolean(options['no-report']),
      format: options.format || 'text',
      maxErrors,
      timestamp: options.timestamp,
      reportDir,
      schemaPath,
      redirectsPath,
      manifestPath,
      indexPath,
      apply: options.command === 'migrate' || options.command === 'fix-frontmatter',
    },
  };
}

function defaultReportName(command, config) {
  if (command === 'index') return configString(config, 'report.index_filename', 'content-index.json');
  if (command === 'report') return configString(config, 'ci.report_filename', 'ci-report.json');
  return configString(config, 'report.filename', 'cli-report.json');
}

/**
 * Entry point for every M5 command. `io` allows tests to inject fs, log,
 * error, and env without touching the real console or filesystem.
 */
