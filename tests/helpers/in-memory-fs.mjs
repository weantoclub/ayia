/**
 * In-memory filesystem adapters shared by unit and integration tests.
 *
 * Two adapters are provided:
 * - `createMemoryFs(files)` stores a flat map of POSIX paths -> Buffer and is
 *   suited for path-level unit checks.
 * - `createTreeFs(root, files)` understands directories and covers recursive
 *   corpus collection, migration planning and index generation.
 */
import { dirname } from 'node:path';
import { toPosix } from '../../src/cli/report.mjs';

const asBuffer = (data) => (Buffer.isBuffer(data) ? data : Buffer.from(String(data ?? ''), 'utf8'));
const normalize = (path) => toPosix(path).replace(/\/+$/u, '');

function notFound(path) {
  const error = new Error(`ENOENT: ${path}`);
  error.code = 'ENOENT';
  return error;
}

/** Flat key/value fs adapter with deterministic directory listings. */
export function createMemoryFs(files = {}) {
  const state = new Map();
  for (const [path, data] of Object.entries(files)) {
    state.set(normalize(path), asBuffer(data));
  }
  return {
    state,
    existsSync(path) {
      const key = normalize(path);
      return state.has(key) || [...state.keys()].some((k) => k.startsWith(key + '/'));
    },
    readdirSync(dir, options) {
      const prefix = normalize(dir) + '/';
      const entries = [];
      const seen = new Set();
      for (const key of state.keys()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const parts = rest.split('/');
        const name = parts[0];
        if (seen.has(name)) continue;
        seen.add(name);
        entries.push({
          name,
          isFile: () => parts.length === 1,
          isDirectory: () => parts.length > 1,
        });
      }
      entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
      return options?.withFileTypes ? entries : entries.map((e) => e.name);
    },
    readFileSync(path, encoding) {
      const key = normalize(path);
      if (!state.has(key)) throw notFound(key);
      const buf = state.get(key);
      return encoding === 'utf8' ? buf.toString('utf8') : buf;
    },
    writeFileSync(path, data) {
      state.set(normalize(path), asBuffer(data));
    },
    unlinkSync(path) {
      const key = normalize(path);
      if (!state.has(key)) throw notFound(key);
      state.delete(key);
    },
    mkdirSync() {},
  };
}
