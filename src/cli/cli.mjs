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
export function run(argv = process.argv.slice(2), io = {}) {
  const log = io.log || ((msg) => console.log(msg));
  const error = io.error || ((msg) => console.error(msg));
  let resolved;
  try {
    resolved = resolveSettings(argv, io);
  } catch (err) {
    error(`CLI configuration error: ${err.message}`);
    return 2;
  }
  const { command, options, extra, errors: argErrors, settings } = resolved;

  if (options.version) {
    log(`ayia-content-cli v${CLI_VERSION}`);
    return 0;
  }
  if (options.help) {
    log(formatUsage(COMMANDS, command && COMMANDS[command] ? command : undefined));
    return 0;
  }
  if (argErrors.length > 0) {
    for (const msg of argErrors) error(`Invalid argument: ${msg}`);
    error(formatUsage(COMMANDS, command && COMMANDS[command] ? command : undefined));
    return 2;
  }
  const effectiveCommand = command || configString(settings.config, 'default_command', 'report');
  if (!COMMANDS[effectiveCommand]) {
    error(`Unknown command "${effectiveCommand}". Expected one of: ${Object.keys(COMMANDS).join(', ')}`);
    error(formatUsage(COMMANDS));
    return 2;
  }
  if (extra.length > 0) {
    error(`Unexpected arguments: ${extra.join(' ')}`);
    return 2;
  }

  try {
    const common = {
      fs: io.fs,
      root: settings.root,
      dryRun: settings.dryRun,
      strict: settings.strict,
      maxErrors: settings.maxErrors,
      timestamp: settings.timestamp,
    };
    let report;
    let extraArtifact = null;

    if (effectiveCommand === 'validate') {
      const result = checkContentValidation(settings.root, {
        ...common,
        schemaPath: settings.schemaPath,
      });
      report = createReport({
        command: effectiveCommand,
        root: settings.root,
        dryRun: settings.dryRun,
        strict: settings.strict,
        maxErrors: settings.maxErrors,
        timestamp: settings.timestamp,
        checks: result.checks,
        errors: result.errors,
        warnings: result.warnings,
        summary: result.summary,
      });
    } else if (effectiveCommand === 'migrate') {
      const result = checkMigration(settings.root, {
        ...common,
        redirectsPath: settings.redirectsPath,
        manifestPath: settings.manifestPath,
        apply: true,
      });
      report = createReport({
        command: effectiveCommand,
        root: settings.root,
        dryRun: settings.dryRun,
        strict: settings.strict,
        maxErrors: settings.maxErrors,
        timestamp: settings.timestamp,
        checks: result.checks,
        errors: result.errors,
        warnings: result.warnings,
        summary: result.summary,
      });
    } else if (effectiveCommand === 'index') {
      const result = checkContentIndex(settings.root, {
        ...common,
        check: settings.check,
        indexPath: settings.indexPath,
      });
      report = createReport({
        command: effectiveCommand,
        root: settings.root,
        dryRun: settings.dryRun,
        strict: settings.strict,
        maxErrors: settings.maxErrors,
        timestamp: settings.timestamp,
        checks: result.checks,
        errors: result.errors,
        warnings: result.warnings,
        summary: result.summary,
      });
      if (!settings.dryRun && !settings.check) {
        extraArtifact = {
          path: settings.indexPath,
          content: JSON.stringify(result.index, null, 2) + '\n',
        };
        report.summary.indexPath = toPosix(settings.indexPath);
      }
    } else if (effectiveCommand === 'fix-frontmatter') {
      const result = checkFrontMatterFix(settings.root, {
        ...common,
        force: settings.force,
      });
      report = createReport({
        command: effectiveCommand,
        root: settings.root,
        dryRun: settings.dryRun,
        strict: settings.strict,
        maxErrors: settings.maxErrors,
        timestamp: settings.timestamp,
        checks: result.checks,
        errors: result.errors,
        warnings: result.warnings,
        summary: result.summary,
      });
    } else {
      const result = buildFullReport(settings.root, {
        ...common,
        command: effectiveCommand,
        schemaPath: settings.schemaPath,
        redirectsPath: settings.redirectsPath,
        manifestPath: settings.manifestPath,
        indexPath: settings.indexPath,
      });
      report = result.report;
    }

    if (!settings.dryRun && !settings.noReport) {
      const reportPath = options.out
        ? resolve(String(options.out))
        : resolve(settings.reportDir, defaultReportName(effectiveCommand, settings.config));
      writeReport(report, reportPath, io.fs || {});
      report.summary.reportPath = toPosix(reportPath);
      if (extraArtifact) {
        writeTextFile(extraArtifact.content, extraArtifact.path, io.fs || {});
      }
      const markdownName = effectiveCommand === 'index'
        ? configString(settings.config, 'report.index_markdown_filename', 'content-index.md')
        : configString(settings.config, 'report.markdown_filename', 'cli-report.md');
      if (settings.format === 'markdown') {
        writeTextFile(renderReportMarkdown(report), resolve(settings.reportDir, markdownName), io.fs || {});
      }
    }

    if (settings.format === 'json') {
      log(JSON.stringify(report, null, 2));
    } else if (options.format === 'markdown') {
      log(renderReportMarkdown(report));
    } else if (!settings.quiet) {
      log(formatReportText(report));
      for (const err of report.errors.slice(0, 20)) {
        error(`  ! ${err.path ? `${err.path}: ` : ''}${err.code} ${err.message}`);
      }
      if (report.errors.length > 20) error(`  ... and ${report.errors.length - 20} more errors`);
      for (const warn of report.warnings.slice(0, 10)) {
        error(`  ~ ${warn.path ? `${warn.path}: ` : ''}${warn.code} ${warn.message}`);
      }
    }
    return exitCodeForStatus(report.status);
  } catch (err) {
    error(`${effectiveCommand} failed: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = run();
}
