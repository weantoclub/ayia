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
export function parseCliConfig(text) {
  const config = {};
  const lines = String(text ?? '').split(/\r?\n/u);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^\uFEFF/u, '');
    const stripped = line.replace(/\s+#.*$/u, '').trim();
    if (!stripped || stripped.startsWith('#')) continue;
    const match = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/u.exec(stripped);
    if (!match) {
      throw new Error(`Invalid CLI config line ${i + 1}: ${line.trim()}`);
    }
    const [, key, raw] = match;
    let value = raw.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    config[key] = value;
  }
  return config;
}

/** Load CLI config with defaults applied; ENOENT falls back to defaults. */
export function loadCliConfig(path, fs = { readFileSync }) {
  const reader = typeof fs.readFileSync === 'function' ? fs.readFileSync : readFileSync;
  let parsed = {};
  try {
    parsed = parseCliConfig(reader(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      parsed = {};
    } else {
      throw error;
    }
  }
  return { ...DEFAULT_CLI_CONFIG, ...parsed };
}

export function configString(config, key, fallback = '') {
  const value = config?.[key];
  return value === undefined || value === '' ? fallback : String(value);
}

export function configBoolean(config, key, fallback = false) {
  const value = config?.[key];
  if (value === undefined || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return /^(true|1|yes|on)$/iu.test(String(value));
}

export function configInteger(config, key, fallback = 0) {
  const value = config?.[key];
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isInteger(n) ? n : fallback;
}

/** Resolve a config path relative to root unless already absolute. */
export function resolveConfiguredPath(root, configuredPath, fallback) {
  const value = String(configuredPath || fallback || '').replace(/\\/gu, '/');
  if (!value) return '';
  return /^([a-zA-Z]:)?\//u.test(value) ? value : `${String(root).replace(/\\/gu, '/').replace(/\/+$/u, '')}/${value}`;
}

export function configPath(root) {
  return resolveConfiguredPath(root, DEFAULT_CONFIG_PATH);
}
