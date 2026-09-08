/**
 * Flat YAML subset loader for config/cli.yaml.
 *
 * Only `key: value` mappings, `#` comments, and optional surrounding quotes
 * are supported. This keeps the CLI dependency-free while still allowing CI to
 * override defaults through a checked-in configuration file.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const CLI_CONFIG_VERSION = '5.0.0';
export const DEFAULT_CONFIG_PATH = 'config/cli.yaml';

export const DEFAULT_CLI_CONFIG = Object.freeze({
  schema_version: CLI_CONFIG_VERSION,
  milestone: 'M5',
  default_command: 'report',
  'defaults.root': '.',
  'defaults.report_dir': 'reports',
  'defaults.schema': 'config/content.schema.json',
  'defaults.redirects': 'config/path-redirects.json',
  'defaults.manifest': 'config/content-manifest.json',
  'defaults.index': 'reports/content-index.json',
  'strict.max_errors': '0',
  'strict.fail_on_warnings': 'true',
  'report.filename': 'cli-report.json',
  'report.markdown_filename': 'cli-report.md',
  'report.index_filename': 'content-index.json',
  'report.index_markdown_filename': 'content-index.md',
  'ci.report_filename': 'ci-report.json',
  'ci.strict': 'true',
});

/** Parse flat YAML text into a string-valued configuration map. */
