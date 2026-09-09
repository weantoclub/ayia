/**
 * Schema-driven front matter validator (M3).
 *
 * Loads config/content.schema.json (draft 2020-12 subset: type, required,
 * additionalProperties, minLength, maxLength, pattern, enum) and applies
 * semantic checks for calendar dates and body checksums. No external
 * dependencies are used.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFrontMatter } from './frontmatter.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SCHEMA_PATH = resolve(SCRIPT_DIR, '../../../config/content.schema.json');

export const VALIDATION_SCHEMA_VERSION = '3.0.0';
export const MILESTONE = 'M3';

export const ALLOWED_THEMES = Object.freeze(['plan', 'odds', 'platform', 'fast3', 'analysis', 'other']);
export const ALLOWED_STATUSES = Object.freeze(['archived', 'review', 'approved', 'rejected']);

export const REQUIRED_FIELDS = Object.freeze([
  'title', 'source', 'theme', 'published_at', 'risk_notice', 'status', 'checksum',
]);

export const DEFAULT_RISK_NOTICE = '风险提示：本文为历史归档内容，涉及彩票与博彩推广信息，仅供合规审查与反诈研究，请勿参与任何赌博活动。';
export const DEFAULT_STATUS = 'archived';

/** Load and cache the JSON Schema definition. */
export function loadSchema(path = DEFAULT_SCHEMA_PATH, fs = { readFileSync }) {
  const raw = typeof fs.readFileSync === 'function' ? fs.readFileSync(path, 'utf8') : readFileSync(path, 'utf8');
  const schema = JSON.parse(raw);
  if (!schema || typeof schema !== 'object' || schema.type !== 'object' || !Array.isArray(schema.required)) {
    throw new Error('INVALID_CONTENT_SCHEMA');
  }
  return schema;
}

/** Normalize body text for deterministic checksum calculation. */
export function normalizeBody(body) {
  return String(body ?? '')
    .replace(/\r\n/gu, '\n')
    .replace(/\r/gu, '\n')
    .replace(/^\n+/u, '')
    .replace(/\n+$/u, '');
}

/** SHA-256 of the normalized Markdown body. */
export function computeBodyChecksum(body) {
  return createHash('sha256').update(normalizeBody(body), 'utf8').digest('hex');
}

/** Strict Gregorian calendar date validation (no JS Date rollover for Feb 30). */
export function isValidCalendarDate(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const [, yyyy, mm, dd] = match;
  const year = Number(yyyy);
  const month = Number(mm);
  const day = Number(dd);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Validate one scalar against a JSON Schema property definition. */
function validateProperty(key, value, definition) {
  const errors = [];
  if (value === undefined) return errors;
  if (typeof value !== 'string') {
    errors.push({ code: 'FIELD_TYPE_INVALID', field: key, message: `${key} must be a string` });
    return errors;
  }
  if (definition.minLength != null && value.length < definition.minLength) {
    errors.push({ code: 'FIELD_EMPTY', field: key, message: `${key} must not be empty` });
  }
  if (definition.maxLength != null && value.length > definition.maxLength) {
    errors.push({ code: 'FIELD_TOO_LONG', field: key, message: `${key} exceeds ${definition.maxLength} characters` });
  }
  if (definition.pattern != null && !new RegExp(definition.pattern, 'u').test(value)) {
    errors.push({ code: 'FIELD_PATTERN_INVALID', field: key, message: `${key} does not match schema pattern` });
  }
  if (Array.isArray(definition.enum) && !definition.enum.includes(value)) {
    errors.push({ code: 'FIELD_ENUM_INVALID', field: key, message: `${key} must be one of: ${definition.enum.join(', ')}`, allowed: definition.enum });
  }
  return errors;
}

/**
 * Validate a parsed front matter object against the schema and semantic rules.
 * @returns {{ok:boolean, errors:Array<{code:string,field?:string,message:string}>}}
 */
export function validateMetadata(metadata, options = {}) {
  const schema = options.schema || loadSchema(options.schemaPath);
  const errors = [];
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return { ok: false, errors: [{ code: 'METADATA_NOT_OBJECT', message: 'Front matter must be a JSON object' }] };
  }

  const defined = schema.properties || {};
  for (const field of schema.required || []) {
    if (!Object.prototype.hasOwnProperty.call(metadata, field) || metadata[field] === undefined || metadata[field] === '') {
      errors.push({ code: 'MISSING_FIELD', field, message: `Missing required field "${field}"` });
    }
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(metadata)) {
      if (!Object.prototype.hasOwnProperty.call(defined, key)) {
        errors.push({ code: 'UNKNOWN_FIELD', field: key, message: `Unknown front matter field "${key}"` });
      }
    }
  }
  for (const [key, definition] of Object.entries(defined)) {
    errors.push(...validateProperty(key, metadata[key], definition));
  }

  if (typeof metadata.published_at === 'string' && !isValidCalendarDate(metadata.published_at)) {
    errors.push({ code: 'INVALID_DATE', field: 'published_at', message: `Invalid calendar date "${metadata.published_at}"` });
  }
  if (options.body !== undefined && typeof metadata.checksum === 'string') {
    const expected = computeBodyChecksum(options.body);
    if (metadata.checksum !== expected) {
      errors.push({ code: 'CHECKSUM_MISMATCH', field: 'checksum', message: 'Body checksum does not match content', expected });
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Validate a full Markdown document (front matter + body).
 * @returns {{ok:boolean, errors:Array, data:object|null, body:string, slug?:string}}
 */
export function validateDocument(document, options = {}) {
  const parsed = parseFrontMatter(document);
  const errors = parsed.errors.map((code) => ({ code, message: code }));
  if (!parsed.ok) {
    return { ok: false, errors, data: null, body: parsed.body };
  }
  const result = validateMetadata(parsed.data, { ...options, body: parsed.body });
  return { ok: result.ok, errors: [...errors, ...result.errors], data: parsed.data, body: parsed.body };
}

/** Extract slug from a canonical content relative path. */
export function slugFromPath(relativePath) {
  const normalized = String(relativePath ?? '').replace(/\\/gu, '/');
  const base = normalized.split('/').pop() || '';
  const slug = base.endsWith('.md') ? base.slice(0, -3) : base;
  if (!/[A-Za-z0-9]/u.test(slug)) return null;
  if (/[\x00-\x1f\x7f<>:"\\|?*]/u.test(slug) || slug === '.' || slug === '..') return null;
  return slug;
}

/**
 * Validate a corpus of documents and reject duplicate slugs.
 * @param {Array<{path:string, document:string}>} documents
 */
export function validateCorpus(documents, options = {}) {
  const schema = options.schema || loadSchema(options.schemaPath);
  const seenSlugs = new Map();
  const files = [];
  const errors = [];

  for (const entry of documents) {
    const relativePath = String(entry?.path ?? '');
    const result = validateDocument(entry?.document, { schema });
    const slug = slugFromPath(relativePath);
    const fileErrors = result.errors.map((e) => ({ ...e, path: relativePath }));
    if (!slug) {
      fileErrors.push({ code: 'INVALID_SLUG', field: 'slug', path: relativePath, message: `Invalid slug in path "${relativePath}"` });
    } else if (seenSlugs.has(slug)) {
      fileErrors.push({ code: 'DUPLICATE_SLUG', field: 'slug', path: relativePath, message: `Duplicate slug "${slug}" (first seen at ${seenSlugs.get(slug)})`, slug, firstPath: seenSlugs.get(slug) });
    } else {
      seenSlugs.set(slug, relativePath);
    }
    files.push({ path: relativePath, slug, ok: fileErrors.length === 0, errors: fileErrors });
    errors.push(...fileErrors);
  }

  return {
    ok: errors.length === 0,
    schemaVersion: VALIDATION_SCHEMA_VERSION,
    milestone: MILESTONE,
    summary: {
      documents: documents.length,
      validFiles: files.filter((f) => f.ok).length,
      invalidFiles: files.filter((f) => !f.ok).length,
      uniqueSlugs: seenSlugs.size,
      errors: errors.length,
    },
    files,
    errors,
  };
}
