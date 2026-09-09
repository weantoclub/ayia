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
export function parseCliArgs(argv = [], specs = OPTION_SPECS) {
  const options = {};
  const positional = [];
  const errors = [];
  const args = Array.from(argv || []);

  for (let i = 0; i < args.length; i++) {
    const token = String(args[i]);
    if (token === '--') {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (token.startsWith('-') && token.length > 1) {
      const eq = token.indexOf('=');
      const rawName = eq === -1 ? token : token.slice(0, eq);
      const inlineValue = eq === -1 ? undefined : token.slice(eq + 1);
      const name = SHORT_ALIASES[rawName] || normalizeOptionName(rawName);
      const spec = Object.prototype.hasOwnProperty.call(specs, name) ? specs[name] : null;
      if (!spec) {
        errors.push(`Unknown option "${rawName}"`);
        continue;
      }
      if (spec.type === 'boolean') {
        if (inlineValue !== undefined && !/^(true|false|1|0)$/iu.test(inlineValue)) {
          errors.push(`Option "--${name}" expects true or false, got "${inlineValue}"`);
          continue;
        }
        options[name] = inlineValue === undefined ? true : /^(true|1)$/iu.test(inlineValue);
        continue;
      }
      let value = inlineValue;
      if (value === undefined) {
        if (i + 1 >= args.length || String(args[i + 1]).startsWith('-')) {
          errors.push(`Option "--${name}" requires a value`);
          continue;
        }
        value = String(args[++i]);
      }
      if (value === '') {
        errors.push(`Option "--${name}" requires a non-empty value`);
        continue;
      }
      if (spec.type === 'integer') {
        if (!/^-?\d+$/u.test(value)) {
          errors.push(`Option "--${name}" expects an integer, got "${value}"`);
          continue;
        }
        const parsed = Number(value);
        if (spec.min != null && parsed < spec.min) {
          errors.push(`Option "--${name}" must be >= ${spec.min}, got ${parsed}`);
          continue;
        }
        options[name] = parsed;
      } else {
        if (Array.isArray(spec.choices) && !spec.choices.includes(value)) {
          errors.push(`Option "--${name}" must be one of: ${spec.choices.join(', ')}`);
          continue;
        }
        options[name] = value;
      }
      continue;
    }
    positional.push(token);
  }

  return {
    command: positional[0] || null,
    options,
    extra: positional.slice(1),
    errors,
  };
}

/** Render help text for the top-level CLI or one command. */
export function formatUsage(commands, command) {
  if (command && !commands[command]) {
    return `Unknown command "${command}".`;
  }
  const optionLines = Object.entries(OPTION_SPECS)
    .map(([name, spec]) => `  --${name.padEnd(14)} ${spec.description}`)
    .join('\n');
  if (command) {
    return `Usage: node src/cli/cli.mjs ${command} [options]\n\n${commands[command].description}\n\nOptions:\n${optionLines}`;
  }
  const commandLines = Object.entries(commands)
    .map(([name, spec]) => `  ${name.padEnd(18)} ${spec.description}`)
    .join('\n');
  return [
    `Ayia content CLI v${CLI_VERSION} (M5)`,
    '',
    'Usage: node src/cli/cli.mjs <command> [options]',
    '',
    'Commands:',
    commandLines,
    '',
    'Options:',
    optionLines,
  ].join('\n');
}
