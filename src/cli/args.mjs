/**
 * Shared command-line argument parser for the M5 content CLI.
 *
 * Supports `--flag`, `--key=value`, `--key value`, camelCase aliases for
 * kebab-case options, and short aliases. Parsing never throws: usage errors are
 * collected for the dispatcher to render and exit with code 2.
 */
export const CLI_VERSION = '5.0.0';

export const OPTION_SPECS = Object.freeze({
  root: { type: 'string', description: 'Repository root directory' },
  config: { type: 'string', description: 'Path to config/cli.yaml' },
  schema: { type: 'string', description: 'Path to content schema JSON' },
  redirects: { type: 'string', description: 'Path to path-redirects.json' },
  manifest: { type: 'string', description: 'Path to content-manifest.json' },
  'report-dir': { type: 'string', description: 'Directory for generated reports' },
  out: { type: 'string', description: 'Explicit output path for the report' },
  format: { type: 'string', choices: ['json', 'text', 'markdown'], description: 'Console output format' },
  'max-errors': { type: 'integer', min: 0, description: 'Allowed error count before failing' },
  timestamp: { type: 'string', description: 'Fixed ISO timestamp for deterministic reports' },
  'dry-run': { type: 'boolean', description: 'Preview changes without writing files' },
  strict: { type: 'boolean', description: 'Fail on warnings and any threshold violation' },
  force: { type: 'boolean', description: 'Rewrite unchanged front matter as well' },
  check: { type: 'boolean', description: 'Compare against a stored index without rebuilding' },
  quiet: { type: 'boolean', description: 'Suppress human-readable console output' },
  'no-report': { type: 'boolean', description: 'Do not write a JSON report file' },
  help: { type: 'boolean', description: 'Print command usage' },
  version: { type: 'boolean', description: 'Print CLI version' },
});

export const SHORT_ALIASES = Object.freeze({ '-h': 'help', '-v': 'version', '-n': 'dry-run' });

/** Normalize camelCase / underscore variants onto canonical kebab-case keys. */
export function normalizeOptionName(name) {
  const cleaned = String(name ?? '').replace(/^--+/u, '').replace(/_/gu, '-');
  return cleaned.replace(/([a-z0-9])([A-Z])/gu, '$1-$2').toLowerCase();
}

/**
 * Parse CLI argv into positional command + typed options.
 * @returns {{command:string|null, options:object, extra:string[], errors:string[]}}
 */
