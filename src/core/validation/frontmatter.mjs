/**
 * Minimal YAML front matter parser/serializer (M3).
 *
 * Supports the flat `key: value` mapping emitted by this project: no nested
 * structures, block scalars, flow collections, or anchors. Values are quoted
 * with JSON string escaping when needed so colons and special characters round
 * trip losslessly. CRLF and LF line endings are both accepted; emitted front
 * matter uses CRLF to match the legacy corpus convention.
 */
export const FRONT_MATTER_DELIMITER = '---';
export const FRONT_MATTER_LINE_ENDING = '\r\n';

const SCALAR_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export function decodeScalar(raw) {
  const value = String(raw ?? '').trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    const inner = value.slice(1, -1);
    try {
      return JSON.parse(`"${inner.replace(/(?<!\\)"/gu, '\\"')}"`);
    } catch {
      throw new Error('FRONT_MATTER_INVALID_QUOTED_SCALAR');
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1).replace(/''/gu, "'");
  }
  if (/[\[\]{}&*!|>%@`#]|^[?\-:]/u.test(value)) {
    throw new Error('FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX');
  }
  if (value.includes(' #')) {
    throw new Error('FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX');
  }
  return value;
}

export function encodeScalar(value) {
  const text = String(value ?? '');
  if (!text) return '""';
  if (/^[\p{L}\p{N}_./@\-：:，。、（）()\[\]【】\s]+$/u.test(text) && !/^\s|\s$/u.test(text) && !/^[#'"&*!|>%`?\-:]/u.test(text) && !text.includes(' #')) {
    return text;
  }
  return JSON.stringify(text);
}

/**
 * Split a Markdown document into front matter data and body.
 * @returns {{ok:boolean, data:object|null, body:string, bodyStart:number, errors:string[]}}
 */
export function parseFrontMatter(document) {
  if (typeof document !== 'string') {
    return { ok: false, data: null, body: '', bodyStart: 0, errors: ['FRONT_MATTER_NOT_STRING'] };
  }
  const normalized = document.replace(/^﻿/u, '');
  const lines = normalized.split(/\r?\n/u);
  if (lines[0] !== FRONT_MATTER_DELIMITER) {
    return { ok: false, data: null, body: normalized, bodyStart: 0, errors: ['FRONT_MATTER_MISSING'] };
  }
  const closeIndex = lines.findIndex((line, i) => i > 0 && line.trim() === FRONT_MATTER_DELIMITER);
  if (closeIndex === -1) {
    return { ok: false, data: null, body: normalized, bodyStart: 0, errors: ['FRONT_MATTER_UNCLOSED'] };
  }

  const data = {};
  const errors = [];
  const seen = new Set();
  for (let i = 1; i < closeIndex; i++) {
    const line = lines[i];
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/u.exec(line);
    if (!match) {
      errors.push(`FRONT_MATTER_MALFORMED_LINE:${i + 1}`);
      continue;
    }
    const [, key, raw] = match;
    if (seen.has(key)) {
      errors.push(`FRONT_MATTER_DUPLICATE_KEY:${key}`);
      continue;
    }
    seen.add(key);
    try {
      data[key] = decodeScalar(raw);
    } catch (error) {
      errors.push(`${error.message}:${key}`);
    }
  }

  const body = lines.slice(closeIndex + 1).join('\n');
  const prefixLength = lines.slice(0, closeIndex + 1).reduce((sum, line) => sum + line.length + 1, 0);
  return { ok: errors.length === 0, data, body, bodyStart: prefixLength, errors };
}

/** Serialize front matter + body using CRLF line endings. */
export function serializeFrontMatter(data, body = '') {
  const eol = FRONT_MATTER_LINE_ENDING;
  const keys = Object.keys(data);
  const block = [
    FRONT_MATTER_DELIMITER,
    ...keys.map((key) => {
      if (!SCALAR_KEY_RE.test(key)) throw new Error(`INVALID_FRONT_MATTER_KEY:${key}`);
      return `${key}: ${encodeScalar(data[key])}`;
    }),
    FRONT_MATTER_DELIMITER,
  ].join(eol);
  const normalizedBody = String(body).replace(/\r\n/gu, '\n').replace(/\n/gu, eol);
  return `${block}${eol}${eol}${normalizedBody}`;
}

/** Strip front matter from a document, returning the original body verbatim. */
export function stripFrontMatter(document) {
  const parsed = parseFrontMatter(document);
  return parsed.ok ? parsed.body : String(document ?? '').replace(/^﻿/u, '');
}
