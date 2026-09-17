/**
 * Machine-readable report builder and writer for the M5 CLI.
 *
 * Reports use a stable JSON envelope consumed by local developers and CI:
 * schemaVersion, milestone, command, timestamp, mode, status, summary, checks,
 * errors, and warnings. Timestamps default to a fixed constant so generated
 * reports are byte-for-byte reproducible unless `--timestamp` is supplied.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const REPORT_SCHEMA_VERSION = '5.0.0';
export const REPORT_MILESTONE = 'M5';
export const DEFAULT_REPORT_TIMESTAMP = '2026-09-26T00:00:00.000Z';

export function toPosix(value) {
  return String(value ?? '').replace(/\\/gu, '/');
}

/** Normalize an issue into a deterministic machine-readable object. */
export function normalizeIssue(issue) {
  if (typeof issue === 'string') return { code: 'CHECK_FAILED', message: issue };
  const entry = issue || {};
  const normalized = {
    code: String(entry.code || 'CHECK_FAILED'),
    message: String(entry.message || entry.code || 'Check failed'),
  };
  if (entry.path != null) normalized.path = toPosix(entry.path);
  if (entry.field != null) normalized.field = String(entry.field);
  if (entry.check != null) normalized.check = String(entry.check);
  return normalized;
}

/**
 * Determine report status from errors, warnings, and strictness.
 * Strict mode promotes warnings to failures.
 */
export function evaluateStatus(report, options = {}) {
  const strict = Boolean(options.strict);
  const maxErrors = Number.isInteger(options.maxErrors) ? options.maxErrors : 0;
  const errors = report.errors?.length || 0;
  const warnings = report.warnings?.length || 0;
  if (errors > maxErrors || (strict && warnings > 0)) return 'fail';
  return report.dryRun ? 'dry-run' : 'pass';
}

export function exitCodeForStatus(status) {
  return status === 'fail' ? 1 : 0;
}

/**
 * Create a report envelope. Checks are sorted by name for deterministic output.
 */
export function createReport(input = {}) {
  const dryRun = Boolean(input.dryRun);
  const strict = Boolean(input.strict);
  const errors = (input.errors || []).map(normalizeIssue);
  const warnings = (input.warnings || []).map(normalizeIssue);
  const checks = (input.checks || []).map((check) => ({
    name: String(check.name || 'check'),
    ok: Boolean(check.ok),
    ...(check.details && typeof check.details === 'object' ? { details: check.details } : {}),
  })).sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const report = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    milestone: REPORT_MILESTONE,
    command: String(input.command || 'report'),
    timestamp: String(input.timestamp || DEFAULT_REPORT_TIMESTAMP),
    root: toPosix(input.root || '.'),
    mode: { dryRun, strict },
    status: 'pass',
    summary: { ...(input.summary || {}) },
    checks,
    errors,
    warnings,
  };
  report.status = evaluateStatus(report, { strict, maxErrors: input.maxErrors ?? 0 });
  return report;
}

/** Write raw UTF-8 text to a path, creating parent directories as needed. */
export function writeTextFile(content, outputPath, fs = { mkdirSync, writeFileSync }) {
  const mkdir = typeof fs.mkdirSync === 'function' ? fs.mkdirSync : mkdirSync;
  const write = typeof fs.writeFileSync === 'function' ? fs.writeFileSync : writeFileSync;
  const target = toPosix(outputPath);
  mkdir(dirname(target), { recursive: true });
  write(target, String(content), 'utf8');
  return target;
}

/** Write a report as pretty-printed JSON, returning its path. */
export function writeReport(report, outputPath, fs = { mkdirSync, writeFileSync }) {
  return writeTextFile(JSON.stringify(report, null, 2) + '\n', outputPath, fs);
}

/** Render a human-readable one-line report summary. */
export function formatReportText(report) {
  const { summary, mode } = report;
  const parts = [`${report.command}: ${report.status}`];
  if (summary.documents != null) parts.push(`${summary.documents} documents`);
  if (summary.checks != null) parts.push(`${summary.checks} checks`);
  if (report.errors.length) parts.push(`${report.errors.length} errors`);
  if (report.warnings.length) parts.push(`${report.warnings.length} warnings`);
  if (mode.dryRun) parts.push('(dry-run)');
  if (mode.strict) parts.push('(strict)');
  return parts.join(', ');
}

/** Render a Markdown report for pull-request comments and CI artifacts. */
export function renderReportMarkdown(report) {
  const lines = [
    `# Content CLI Report: ${report.command}`,
    '',
    `- Status: **${report.status}**`,
    `- Milestone: ${report.milestone} (schema v${report.schemaVersion})`,
    `- Timestamp: ${report.timestamp}`,
    `- Mode: dry-run=${report.mode.dryRun}, strict=${report.mode.strict}`,
    `- Root: \`${report.root}\``,
    '',
    '## Summary',
    '',
    '| Key | Value |',
    '| --- | --- |',
  ];
  for (const [key, value] of Object.entries(report.summary)) {
    lines.push(`| ${key} | ${typeof value === 'object' ? JSON.stringify(value) : value} |`);
  }
  lines.push('', '## Checks', '', '| Check | Result |', '| --- | --- |');
  for (const check of report.checks) {
    lines.push(`| ${check.name} | ${check.ok ? 'PASS' : 'FAIL'} |`);
  }
  if (report.errors.length) {
    lines.push('', '## Errors', '');
    for (const err of report.errors) {
      lines.push(`- \`${err.code}\` ${err.path ? `\`${err.path}\`: ` : ''}${err.message}`);
    }
  }
  if (report.warnings.length) {
    lines.push('', '## Warnings', '');
    for (const warn of report.warnings) {
      lines.push(`- \`${warn.code}\` ${warn.path ? `\`${warn.path}\`: ` : ''}${warn.message}`);
    }
  }
  return lines.join('\n') + '\n';
}
