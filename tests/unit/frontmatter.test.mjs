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

test('decodeScalar rejects unsupported YAML syntax and malformed quoted scalars', () => {
  assert.throws(() => decodeScalar('[a, b]'), /FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX/);
  assert.throws(() => decodeScalar('{a: 1}'), /FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX/);
  assert.throws(() => decodeScalar('&anchor'), /FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX/);
  assert.throws(() => decodeScalar('value # inline comment'), /FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX/);
  assert.throws(() => decodeScalar('"unterminated'), /FRONT_MATTER_INVALID_QUOTED_SCALAR/);
  assert.throws(() => decodeScalar('"bad \\q escape"'), /FRONT_MATTER_INVALID_QUOTED_SCALAR/);
});

test('encodeScalar emits safe bare scalars or JSON-quoted strings', () => {
  assert.equal(encodeScalar('大小双单'), '大小双单');
  assert.equal(encodeScalar(''), '""');
  assert.equal(encodeScalar('title: with colon'), '"title: with colon"');
  assert.equal(encodeScalar('#leading'), '"#leading"');
  assert.equal(encodeScalar(' leading'), '" leading"');
  assert.equal(encodeScalar('a\nb'), '"a\\nb"');
  assert.equal(decodeScalar(encodeScalar('a # b')), 'a # b');
});

test('parseFrontMatter accepts CRLF/LF, BOM, comments and blank lines', () => {
  const crlf = makeValidDocument();
  const parsed = parseFrontMatter(crlf);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.data, VALID_METADATA);
  assert.equal(parsed.body, VALID_BODY);
  assert.ok(parsed.bodyStart > crlf.indexOf(FRONT_MATTER_DELIMITER));

  const lf = '\uFEFF---\n# comment\n\ntitle: 示例\n---\n\n正文\n';
  const parsedLf = parseFrontMatter(lf);
  assert.equal(parsedLf.ok, true);
  assert.deepEqual(parsedLf.data, { title: '示例' });
  assert.equal(parsedLf.body, '\n正文\n');
});

test('parseFrontMatter reports missing, unclosed and non-string input', () => {
  assert.deepEqual(parseFrontMatter(null).errors, ['FRONT_MATTER_NOT_STRING']);
  assert.deepEqual(parseFrontMatter('plain body').errors, ['FRONT_MATTER_MISSING']);
  assert.equal(parseFrontMatter('plain body').body, 'plain body');
  assert.deepEqual(parseFrontMatter('---\ntitle: x\n').errors, ['FRONT_MATTER_UNCLOSED']);
});

test('parseFrontMatter collects malformed lines, duplicate keys and invalid scalars', () => {
  const doc = [
    '---',
    'title: 正常',
    'bad line without colon',
    'title: 重复',
    'source: [array]',
    '---',
    'body',
  ].join('\n');
  const parsed = parseFrontMatter(doc);
  assert.equal(parsed.ok, false);
  assert.deepEqual(parsed.errors, [
    'FRONT_MATTER_MALFORMED_LINE:3',
    'FRONT_MATTER_DUPLICATE_KEY:title',
    'FRONT_MATTER_UNSUPPORTED_YAML_SYNTAX:source',
  ]);
  assert.equal(parsed.data.title, '正常');
  assert.equal(parsed.body, 'body');
});

test('serializeFrontMatter round-trips metadata and normalizes body line endings', () => {
  const serialized = serializeFrontMatter(VALID_METADATA, '第一行\n第二行\r\n');
  assert.ok(serialized.includes(FRONT_MATTER_LINE_ENDING));
  const parsed = parseFrontMatter(serialized);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.data, VALID_METADATA);
  assert.equal(parsed.body, '第一行\r\n第二行\r\n');
  assert.equal(serializeFrontMatter(VALID_METADATA, serialized.split('---\r\n')[2]), serialized);
});

test('serializeFrontMatter rejects invalid keys and stripFrontMatter preserves body', () => {
  assert.throws(() => serializeFrontMatter({ 'bad-key': 'x' }), /INVALID_FRONT_MATTER_KEY/);
  assert.equal(stripFrontMatter(makeValidDocument()), VALID_BODY);
  assert.equal(stripFrontMatter('\uFEFFplain body'), 'plain body');
  assert.equal(stripFrontMatter('---\nunclosed'), '---\nunclosed');
});
