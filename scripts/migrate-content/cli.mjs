#!/usr/bin/env node
/**
 * Content migration CLI (M2).
 *
 *   node scripts/migrate-content/cli.mjs plan    # show idempotent migration plan
 *   node scripts/migrate-content/cli.mjs apply   # move files + write path-redirects.json
 *   node scripts/migrate-content/cli.mjs verify  # verify redirects & content integrity
 *
 * All commands accept --root=<dir> for testing against a sandbox directory.
 */
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildMigrationPlan,
  isSafeRelativePath,
  MIGRATION_SCHEMA_VERSION,
  MILESTONE,
  REDIRECT_CONFIG_PATH,
  resolveRedirect,
} from './core.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SCRIPT_DIR, '../..');
export const DEFAULT_REDIRECTS_PATH = resolve(REPO_ROOT, REDIRECT_CONFIG_PATH);

const COMMANDS = new Set(['plan', 'apply', 'verify']);

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq === -1) {
        options[arg.slice(2)] = true;
      } else {
        options[arg.slice(2, eq)] = arg.slice(eq + 1);
      }
    } else {
      positional.push(arg);
    }
  }
  return { command: positional[0] || 'plan', options, extra: positional.slice(1) };
}

function loadJson(fs, path, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function ensureDir(fs, dir) {
  if (typeof fs.mkdirSync !== 'function') return;
  fs.mkdirSync(dir, { recursive: true });
}

function writeJson(fs, path, data) {
  ensureDir(fs, dirname(path));
  fs.writeFileSync(path, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function buildRedirectConfig(plan, existing = {}) {
  const redirects = {
    ...(existing.redirects || {}),
    ...plan.redirects,
  };
  return {
    schemaVersion: MIGRATION_SCHEMA_VERSION,
    milestone: MILESTONE,
    generatedAt: existing.generatedAt || '2026-07-14T00:00:00.000Z',
    description: 'Legacy root Markdown path -> canonical content/<year>/<theme>/<source-group>/<slug>.md',
    redirects: Object.fromEntries(Object.keys(redirects).sort().map((k) => [k, redirects[k]])),
  };
}

/** Execute the migration plan atomically per file, preserving exact bytes. */
export function applyPlan(plan, fs = nodeFs) {
  let moved = 0;
  const failures = [];
  for (const op of plan.operations) {
    const src = `${plan.root}/${op.sourcePath}`;
    const dst = `${plan.root}/${op.destination}`;
    if (!isSafeRelativePath(op.destination)) {
      failures.push({ sourcePath: op.sourcePath, reason: 'UNSAFE_DESTINATION' });
      continue;
    }
    try {
      ensureDir(fs, dirname(dst));
      if (typeof fs.existsSync === 'function' && fs.existsSync(dst)) {
        const existingBytes = fs.readFileSync(dst);
        const existingHash = createHash('sha256').update(existingBytes).digest('hex');
        if (existingHash === op.sha256) {
          if (typeof fs.unlinkSync === 'function') fs.unlinkSync(src);
          moved++;
          continue;
        }
        failures.push({ sourcePath: op.sourcePath, reason: 'DESTINATION_ALREADY_EXISTS' });
        continue;
      }
      const bytes = fs.readFileSync(src);
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (hash !== op.sha256) {
        failures.push({ sourcePath: op.sourcePath, reason: 'SOURCE_CHANGED_DURING_MIGRATION' });
        continue;
      }
      fs.writeFileSync(dst, bytes);
      const writtenHash = createHash('sha256').update(fs.readFileSync(dst)).digest('hex');
      if (writtenHash !== hash) {
        failures.push({ sourcePath: op.sourcePath, reason: 'DESTINATION_HASH_MISMATCH' });
        continue;
      }
      fs.unlinkSync(src);
      moved++;
    } catch (error) {
      failures.push({ sourcePath: op.sourcePath, reason: `IO_ERROR:${error.code || error.message}` });
    }
  }
  return { moved, failures };
}

/** Verify redirect map integrity against the filesystem and optional baseline manifest. */
export function verifyRedirects(root, redirectsConfig, fs = nodeFs, manifest = null) {
  const rootNorm = String(root).replace(/\\/gu, '/').replace(/\/+$/u, '');
  const redirects = redirectsConfig.redirects || {};
  const results = {
    checked: 0,
    missingTargets: [],
    unsafeTargets: [],
    hashMismatches: [],
    unmappedLegacy: [],
  };

  const baselineBySource = new Map(
    (manifest?.files || []).map((f) => [`legacy/${f.filename}`, f.sha256])
  );

  for (const [from, to] of Object.entries(redirects)) {
    results.checked++;
    if (typeof to !== 'string' || !isSafeRelativePath(to) || !to.startsWith('content/')) {
      results.unsafeTargets.push({ from, to });
      continue;
    }
    const target = `${rootNorm}/${to}`;
    try {
      const bytes = fs.readFileSync(target);
      const expected = baselineBySource.get(from);
      if (expected) {
        const actual = createHash('sha256').update(bytes).digest('hex');
        if (actual !== expected) results.hashMismatches.push({ from, to });
      }
    } catch {
      results.missingTargets.push({ from, to });
    }
  }

  if (manifest) {
    for (const file of manifest.files || []) {
      const key = `legacy/${file.filename}`;
      const mapped = resolveRedirect(redirectsConfig, key);
      if (!mapped) results.unmappedLegacy.push(key);
    }
  }

  results.ok =
    results.missingTargets.length === 0 &&
    results.unsafeTargets.length === 0 &&
    results.hashMismatches.length === 0 &&
    results.unmappedLegacy.length === 0;
  return results;
}

export function run(argv = process.argv.slice(2), io = {}) {
  const log = io.log || ((msg) => console.log(msg));
  const error = io.error || ((msg) => console.error(msg));
  const { command, options, extra } = parseArgs(argv);
  if (!COMMANDS.has(command)) {
    error(`Unknown command "${command}". Expected one of: ${[...COMMANDS].join(', ')}`);
    return 2;
  }
  if (extra.length > 0) {
    error(`Unexpected arguments: ${extra.join(' ')}`);
    return 2;
  }

  const root = options.root ? resolve(String(options.root)) : REPO_ROOT;
  const redirectsPath = options.redirects
    ? resolve(String(options.redirects))
    : resolve(root, REDIRECT_CONFIG_PATH);
  const fs = io.fs || nodeFs;

  try {
    const existing = loadJson(fs, redirectsPath, {});
    const plan = buildMigrationPlan({ root, fs, redirects: existing });

    if (command === 'plan') {
      log(JSON.stringify({
        command: 'plan',
        root,
        summary: plan.summary,
        errors: plan.errors.slice(0, 20),
        sampleOperations: plan.operations.slice(0, 5),
      }, null, 2));
      return plan.errors.length > 0 ? 1 : 0;
    }

    if (command === 'apply') {
      if (plan.errors.length > 0 && !options.force) {
        error(`Migration aborted: ${plan.errors.length} planning errors. Sample: ${JSON.stringify(plan.errors.slice(0, 5))}`);
        return 1;
      }
      const outcome = applyPlan(plan, fs);
      const config = buildRedirectConfig(plan, existing);
      writeJson(fs, redirectsPath, config);
      log(`Applied ${outcome.moved} moves, ${plan.skipped.length} already migrated, ${plan.errors.length + outcome.failures.length} errors, ${Object.keys(config.redirects).length} redirects -> ${redirectsPath}`);
      for (const failure of outcome.failures.slice(0, 10)) error(`  ! ${failure.sourcePath}: ${failure.reason}`);
      return plan.errors.length + outcome.failures.length > 0 ? 1 : 0;
    }

    const manifestPath = resolve(root, 'config/content-manifest.json');
    const manifest = loadJson(fs, manifestPath, null);
    const result = verifyRedirects(root, existing, fs, manifest);
    log(`Verified ${result.checked} redirects: missing=${result.missingTargets.length}, unsafe=${result.unsafeTargets.length}, hashMismatch=${result.hashMismatches.length}, unmapped=${result.unmappedLegacy.length}`);
    if (!result.ok) {
      for (const item of [...result.missingTargets, ...result.unsafeTargets, ...result.hashMismatches].slice(0, 10)) {
        error(`  ! ${item.from} -> ${item.to}`);
      }
      return 1;
    }
    return 0;
  } catch (err) {
    error(`Migration ${command} failed: ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = run();
}
