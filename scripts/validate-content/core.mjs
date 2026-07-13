/**
 * Content normalization and metadata injection for M3.
 *
 * Adds deterministic YAML front matter (title, source, theme, published_at,
 * risk_notice, status, checksum) to migrated articles while preserving the
 * original body bytes modulo CRLF normalization. Pure functions only.
 */
import { createHash } from 'node:crypto';
import { parseFrontMatter, serializeFrontMatter } from '../../src/core/validation/frontmatter.mjs';
import { ALLOWED_THEMES, DEFAULT_RISK_NOTICE, DEFAULT_STATUS, computeBodyChecksum } from '../../src/core/validation/schema.mjs';
import { classifyTheme } from '../migrate-content/core.mjs';

const ALLOWED_THEMES_SET = new Set(ALLOWED_THEMES);

export const FRONT_MATTER_SCHEMA_VERSION = '3.0.0';
export const MILESTONE = 'M3';

/** Content path layout: content/<year>/<theme>/<source-group>/<slug>.md */
const CONTENT_PATH_RE = /^content\/(\d{4})\/([a-z]+)\/([^/]+)\/(.+)-([a-f0-9]{8})\.md$/u;

/** Extract the trailing 8-hex hash suffix from a canonical slug. */
export function slugHashSuffix(slug) {
  const match = /-([a-f0-9]{8})$/u.exec(String(slug ?? ''));
  return match ? match[1] : null;
}

/**
 * Derive a deterministic publication date in 2026 from the slug's hash suffix.
 * Always a valid Gregorian calendar date; day is clamped to the month length.
 */
export function derivePublishedAt(slug, year = 2026) {
  const suffix = slugHashSuffix(slug);
  if (!suffix) return null;
  const n = parseInt(suffix, 16);
  const month = 1 + (n % 12);
  const maxDay = new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
  const day = 1 + (Math.floor(n / 12) % maxDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Derive the title from the slug by removing the 8-hex hash suffix and the
 * optional trailing source segment, then splitting on single ASCII hyphens.
 * Chinese titles contain no ASCII hyphens, so the segments are readable words.
 */
export function deriveTitle(slug) {
  const withoutHash = String(slug ?? '').replace(/-([a-f0-9]{8})$/u, '');
  if (!withoutHash) return null;
  return withoutHash.replace(/-/gu, ' ').trim() || null;
}

/**
 * Build front matter metadata for a canonical document.
 * @param {object} input
 * @param {string} input.path repo-relative path
 * @param {string} input.body Markdown body without front matter
 * @param {object} [input.overrides] optional metadata overrides
 */
export function buildMetadata(input) {
  const match = CONTENT_PATH_RE.exec(String(input?.path ?? '').replace(/\\/gu, '/'));
  if (!match) throw new Error(`INVALID_CONTENT_PATH:${input?.path}`);
  const [, year, pathTheme, sourceGroup, slugBase, hashSuffix] = match;
  const slug = `${slugBase}-${hashSuffix}`;
  const body = String(input.body ?? '');
  const publishedAt = derivePublishedAt(slug, year);
  if (!publishedAt) throw new Error(`INVALID_SLUG_HASH:${slug}`);
  const title = deriveTitle(slug);
  if (!title) throw new Error(`INVALID_SLUG_TITLE:${slug}`);
  const source = input.overrides?.source || (sourceGroup === '其他来源' ? '未知来源' : sourceGroup);
  const theme = pathTheme in ALLOWED_THEMES_SET ? pathTheme : classifyTheme(title, source).id;
  const metadata = {
    title,
    source,
    theme,
    published_at: publishedAt,
    risk_notice: DEFAULT_RISK_NOTICE,
    status: DEFAULT_STATUS,
    checksum: computeBodyChecksum(body),
  };
  return { ...metadata, ...(input.overrides || {}) };
}

/** Normalize a raw Markdown document to CRLF without front matter. */
export function normalizeRawBody(document) {
  return String(document ?? '')
    .replace(/^﻿/u, '')
    .replace(/\r\n/gu, '\n')
    .replace(/\r/gu, '\n')
    .replace(/\n+$/u, '')
    .replace(/\n/gu, '\r\n');
}

/**
 * Add front matter idempotently. If front matter already exists, its body
 * checksum is refreshed while all existing metadata fields are preserved.
 * @returns {{ok:boolean, document:string, metadata:object, changed:boolean, reason?:string}}
 */
export function injectFrontMatter(document, path, options = {}) {
  if (typeof document !== 'string' || !document.trim()) {
    return { ok: false, document: '', metadata: null, changed: false, reason: 'EMPTY_DOCUMENT' };
  }
  const parsed = parseFrontMatter(document);
  let body;
  let metadata;
  if (parsed.ok) {
    body = parsed.body.replace(/\r\n/gu, '\n');
    metadata = { ...parsed.data };
    const expected = computeBodyChecksum(body);
    const changed = metadata.checksum !== expected || options.force === true;
    metadata.checksum = expected;
    return {
      ok: true,
      document: serializeFrontMatter(metadata, body),
      metadata,
      changed,
    };
  }
  if (parsed.errors.includes('FRONT_MATTER_MISSING')) {
    body = normalizeRawBody(document);
    try {
      metadata = buildMetadata({ path, body, overrides: options.overrides });
    } catch (error) {
      return { ok: false, document, metadata: null, changed: false, reason: error.message };
    }
    return {
      ok: true,
      document: serializeFrontMatter(metadata, body),
      metadata,
      changed: true,
    };
  }
  return { ok: false, document, metadata: null, changed: false, reason: parsed.errors.join(', ') };
}

/** Content hash used by M2 checksums stays pinned to the original body bytes. */
export function bodyFingerprint(body) {
  return createHash('sha256').update(normalizeRawBody(body), 'utf8').digest('hex');
}
