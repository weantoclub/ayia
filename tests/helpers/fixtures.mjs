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

export const VALID_BODY = '大小双单技巧正文\n\n保留原始合规提示。';
export const VALID_CHECKSUM = computeBodyChecksum(VALID_BODY);
export const VALID_METADATA = Object.freeze({
  title: '大小双单技巧 豆瓣旅游',
  source: '社区平台',
  theme: 'odds',
  published_at: '2026-04-20',
  risk_notice: DEFAULT_RISK_NOTICE,
  status: DEFAULT_STATUS,
  checksum: VALID_CHECKSUM,
});

export function makeValidDocument(overrides = {}, body = VALID_BODY) {
  return serializeFrontMatter({ ...VALID_METADATA, ...overrides }, body);
}

/** Build a canonical document with front matter derived from its path and body. */
export function makeCanonicalDocument(relativePath, body) {
  const slug = relativePath.split('/').pop().replace(/\.md$/u, '');
  const [year, theme, sourceGroup] = relativePath.split('/');
  const metadata = {
    title: deriveTitle(slug),
    source: sourceGroup === '其他来源' ? '未知来源' : sourceGroup,
    theme,
    published_at: derivePublishedAt(slug, year),
    risk_notice: DEFAULT_RISK_NOTICE,
    status: DEFAULT_STATUS,
    checksum: computeBodyChecksum(body),
  };
  return serializeFrontMatter(metadata, body);
}

/** Fixed legacy corpus fixture: valid files, malformed year prefix, and invalid names. */
