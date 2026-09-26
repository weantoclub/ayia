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
