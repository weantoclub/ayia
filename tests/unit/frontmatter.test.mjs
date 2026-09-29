import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FRONT_MATTER_DELIMITER,
  FRONT_MATTER_LINE_ENDING,
  decodeScalar,
  encodeScalar,
  parseFrontMatter,
  serializeFrontMatter,
  stripFrontMatter,
} from '../../src/core/validation/frontmatter.mjs';
import { VALID_BODY, VALID_METADATA, makeValidDocument } from '../helpers/fixtures.mjs';

test('decodeScalar handles plain, double-quoted, single-quoted and escaped values', () => {
  assert.equal(decodeScalar('大小双单'), '大小双单');
  assert.equal(decodeScalar('"title: value"'), 'title: value');
  assert.equal(decodeScalar('"a \\"quote\\" b"'), 'a "quote" b');
  assert.equal(decodeScalar("'it''s fine'"), "it's fine");
  assert.equal(decodeScalar('"line1\\nline2"'), 'line1\nline2');
  assert.equal(decodeScalar('""'), '');
  assert.equal(decodeScalar(null), '');
});
