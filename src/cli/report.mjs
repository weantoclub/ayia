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
