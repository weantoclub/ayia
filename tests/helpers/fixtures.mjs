/**
 * Fixed, self-contained fixtures for validator, parser, migrator and index tests.
 *
 * All checksums are derived from the exact fixture bodies so snapshot files stay
 * deterministic across platforms (LF on disk, CRLF inside serialized front matter).
 */
import { createHash } from 'node:crypto';
import { DEFAULT_RISK_NOTICE, DEFAULT_STATUS, computeBodyChecksum } from '../../src/core/validation/schema.mjs';
import { serializeFrontMatter } from '../../src/core/validation/frontmatter.mjs';
import { derivePublishedAt, deriveTitle } from '../../scripts/validate-content/core.mjs';

export const FIXED_TIMESTAMP = '2026-11-05T00:00:00.000Z';
export const FIXTURE_SLUG = '大小双单技巧-豆瓣旅游-1234abcd';
export const FIXTURE_CANONICAL_PATH = `content/2026/odds/社区平台/${FIXTURE_SLUG}.md`;

export function sha256(text) {
  return createHash('sha256').update(Buffer.from(String(text), 'utf8')).digest('hex');
}

