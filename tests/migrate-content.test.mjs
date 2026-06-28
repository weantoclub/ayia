import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  buildContentSlug,
  buildDestination,
  classifySourceGroup,
  classifyTheme,
  isSafePathSegment,
  isSafeRelativePath,
  legacyPath,
  normalizeSourceSegment,
  parseForMigration,
  recoverLegacyFilename,
  resolveRedirect,
  toRelativePath,
} from '../scripts/migrate-content/core.mjs';
import {
  applyPlan,
  buildRedirectConfig,
  run,
  verifyRedirects,
} from '../scripts/migrate-content/cli.mjs';

const hashOf = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
const SAMPLE_HASH = hashOf('sample article body');

function makeMemoryFs(files = {}) {
  const state = new Map(Object.entries(files));
  return {
    state,
    existsSync(p) {
      return state.has(p.replace(/\\/gu, '/'));
    },
    readdirSync(dir, opts) {
      const prefix = dir.replace(/\\/gu, '/').replace(/\/+$/u, '') + '/';
      const entries = [];
      const seen = new Set();
      for (const key of state.keys()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        const parts = rest.split('/');
        const name = parts[0];
        if (seen.has(name)) continue;
        seen.add(name);
        entries.push({ name, isFile: () => parts.length === 1, isDirectory: () => parts.length > 1 });
      }
      return opts?.withFileTypes ? entries : entries.map((e) => e.name);
    },
    readFileSync(p) {
      const key = p.replace(/\\/gu, '/');
      if (!state.has(key)) {
        const err = new Error(`ENOENT: ${key}`);
        err.code = 'ENOENT';
        throw err;
      }
      return state.get(key);
    },
    writeFileSync(p, data) {
      state.set(p.replace(/\\/gu, '/'), Buffer.isBuffer(data) ? data : Buffer.from(data));
    },
    unlinkSync(p) {
      state.delete(p.replace(/\\/gu, '/'));
    },
    mkdirSync() {},
  };
}

/** Minimal Dirent-like fs adapter for root + legacy directory simulation. */
function makeSandboxFs(rootFiles = {}, legacyFiles = {}, extraFiles = {}) {
  const root = '/repo';
  const state = new Map();
  for (const [name, body] of Object.entries(rootFiles)) state.set(`${root}/${name}`, Buffer.from(body, 'utf8'));
  for (const [name, body] of Object.entries(legacyFiles)) state.set(`${root}/legacy/${name}`, Buffer.from(body, 'utf8'));
  for (const [name, body] of Object.entries(extraFiles)) state.set(`${root}/${name}`, Buffer.from(body, 'utf8'));
  return {
    root,
    state,
    existsSync: (p) => [...state.keys()].some((k) => k === p || k.startsWith(p + '/')),
    readdirSync(dir, opts) {
      const norm = dir.replace(/\/+$/u, '');
      if (norm === root) {
        return Object.keys(rootFiles).map((name) => ({ name, isFile: () => true, isDirectory: () => false }));
      }
      if (norm === `${root}/legacy`) {
        return Object.keys(legacyFiles).map((name) => ({ name, isFile: () => true, isDirectory: () => false }));
      }
      const err = new Error(`ENOENT: ${dir}`);
      err.code = 'ENOENT';
      throw err;
    },
    readFileSync(p) {
      const key = p.replace(/\\/gu, '/');
      if (!state.has(key)) {
        const err = new Error(`ENOENT: ${key}`);
        err.code = 'ENOENT';
        throw err;
      }
      return state.get(key);
    },
    writeFileSync(p, data) {
      state.set(p.replace(/\\/gu, '/'), Buffer.isBuffer(data) ? data : Buffer.from(data));
    },
    unlinkSync(p) {
      state.delete(p.replace(/\\/gu, '/'));
    },
    mkdirSync() {},
  };
}

test('classifyTheme follows priority order and falls back to other', () => {
  assert.equal(classifyTheme('快3导师计划').id, 'plan');
  assert.equal(classifyTheme('大小双单走势技巧').id, 'odds');
  assert.equal(classifyTheme('平台app下载').id, 'platform');
  assert.equal(classifyTheme('一分快3必中规律').id, 'fast3');
  assert.equal(classifyTheme('和值走势预测').id, 'analysis');
  assert.equal(classifyTheme('随机标题', '未知来源').id, 'other');
});

test('classifySourceGroup buckets known source families', () => {
  assert.equal(classifySourceGroup('豆瓣旅游'), '社区平台');
  assert.equal(classifySourceGroup('爱奇艺县域'), '视频与内容');
  assert.equal(classifySourceGroup('搜狗文摘'), '搜索与工具');
  assert.equal(classifySourceGroup('头条资讯'), '财经媒体');
  assert.equal(classifySourceGroup('启盛财经'), '财经媒体');
  assert.equal(classifySourceGroup(''), '其他来源');
});

test('normalizeSourceSegment strips punctuation and rejects empty results', () => {
  assert.equal(normalizeSourceSegment('搜狗：文摘/2026'), '搜狗-文摘2026');
  assert.equal(normalizeSourceSegment('---'), null);
  assert.equal(normalizeSourceSegment(null), null);
});

test('buildContentSlug is deterministic and hash-unique', () => {
  const parsed = { topic: '大小双单技巧', source: '豆瓣旅游' };
  const a = buildContentSlug(parsed, SAMPLE_HASH);
  assert.equal(a, buildContentSlug(parsed, SAMPLE_HASH));
  assert.ok(a.endsWith(`-${SAMPLE_HASH.slice(0, 8)}`));
  assert.notEqual(a, buildContentSlug(parsed, hashOf('other')));
  assert.throws(() => buildContentSlug(parsed, 'not-a-hash'), /Invalid SHA-256/);
});

test('path safety rejects traversal, absolute, control chars and reserved names', () => {
  assert.equal(isSafePathSegment('大小双单'), true);
  assert.equal(isSafePathSegment('..'), false);
  assert.equal(isSafePathSegment('.'), false);
  assert.equal(isSafePathSegment('a/b'), false);
  assert.equal(isSafePathSegment('a\u0000b'), false);
  assert.equal(isSafePathSegment('C:'), false);
  assert.equal(isSafeRelativePath('content/2026/odds/财经媒体/a.md'), true);
  assert.equal(isSafeRelativePath('content/../../etc/passwd'), false);
  assert.equal(isSafeRelativePath('/content/2026/a.md'), false);
});

test('buildDestination validates metadata and year', () => {
  const parsed = { ok: true, topic: '大小双单技巧', source: '豆瓣旅游' };
  const dest = buildDestination(parsed, SAMPLE_HASH);
  assert.equal(dest.ok, true);
  assert.equal(dest.relativePath, `content/2026/odds/社区平台/大小双单技巧-豆瓣旅游-${SAMPLE_HASH.slice(0, 8)}.md`);
  assert.equal(buildDestination({ ok: false, topic: 'x', source: 'y' }, SAMPLE_HASH).error, 'INVALID_LEGACY_METADATA');
  assert.equal(buildDestination(parsed, SAMPLE_HASH, '20XX').error, 'INVALID_YEAR');
  assert.equal(buildDestination(parsed, 'bad').error, 'INVALID_HASH');
});

test('recoverLegacyFilename handles malformed year prefixes', () => {
  const recovered = recoverLegacyFilename('{202秒懂实战版：大小倍投公式-凤凰园艺.md');
  assert.ok(recovered);
  assert.equal(recovered.year, '2026');
  assert.equal(recovered.topic, '大小倍投公式');
  assert.equal(recovered.source, '凤凰园艺');
  assert.deepEqual(recoverLegacyFilename('garbage.md'), null);
  const result = parseForMigration('{2026百度基金：大小双单app-头条资讯.md');
  assert.equal(result.recovered, false);
  assert.equal(result.parsed.ok, true);
});

test('toRelativePath normalizes Windows separators and guards escapes', () => {
  assert.equal(toRelativePath('C:\\repo\\', 'C:\\repo\\content\\2026\\a.md'), 'content/2026/a.md');
  assert.throws(() => toRelativePath('/repo', '/other/a.md'), /outside root/);
});

test('resolveRedirect supports both legacy-prefixed and bare legacy names', () => {
  const redirects = { redirects: { 'legacy/a.md': 'content/2026/odds/a.md' } };
  assert.equal(resolveRedirect(redirects, 'legacy/a.md'), 'content/2026/odds/a.md');
  assert.equal(resolveRedirect(redirects, 'a.md'), 'content/2026/odds/a.md');
  assert.equal(resolveRedirect(redirects, 'missing.md'), null);
  assert.equal(resolveRedirect(redirects, ''), null);
  assert.equal(legacyPath('a.md'), 'legacy/a.md');
});

test('CLI plan/apply/verify is idempotent and preserves content hashes', () => {
  const body = '大小双单技巧正文 ✅ 信誉平台';
  const filename = '{2026百度基金：大小双单app-头条资讯.md';
  const fs = makeSandboxFs({ [filename]: body });
  const logs = [];
  const io = { fs, log: (m) => logs.push(m), error: () => {} };

  assert.equal(run(['plan', '--root', fs.root], io), 0);
  assert.equal(run(['apply', '--root', fs.root], io), 0);
  const firstConfig = JSON.parse(fs.state.get(`${fs.root}/config/path-redirects.json`).toString('utf8'));
  assert.equal(Object.keys(firstConfig.redirects).length, 2);
  assert.equal(fs.state.has(`${fs.root}/${filename}`), false);

  const dest = firstConfig.redirects[`legacy/${filename}`];
  assert.equal(fs.state.get(`${fs.root}/${dest}`).toString('utf8'), body);

  assert.equal(run(['plan', '--root', fs.root], io), 0);
  assert.equal(run(['apply', '--root', fs.root], io), 0);
  assert.equal(run(['verify', '--root', fs.root], io), 0);

  const secondConfig = JSON.parse(fs.state.get(`${fs.root}/config/path-redirects.json`).toString('utf8'));
  assert.deepEqual(secondConfig.redirects, firstConfig.redirects);
});

test('applyPlan handles redirect target conflict and malformed filenames', () => {
  const filename = '{202秒懂实战版：大小倍投公式-凤凰园艺.md';
  const body = 'legacy content';
  const fs = makeSandboxFs({ [filename]: body });
  const plan = requirePlan(fs);
  assert.equal(plan.errors.length, 0);
  assert.equal(plan.operations[0].recovered, true);

  const conflict = requirePlan(fs, {
    redirects: { [`legacy/${filename}`]: 'content/2026/other/旧路径.md' },
  });
  assert.equal(conflict.operations.length, 0);
  assert.equal(conflict.errors[0].reason, 'REDIRECT_TARGET_CONFLICT');
});

test('verifyRedirects detects missing targets, unsafe paths and hash mismatches', () => {
  const hash = hashOf('original');
  const fs = makeMemoryFs({ '/repo/content/2026/odds/a.md': 'tampered' });
  const config = {
    redirects: {
      'legacy/a.md': 'content/2026/odds/a.md',
      'legacy/b.md': 'content/2026/odds/missing.md',
      'legacy/c.md': '../../outside.md',
    },
  };
  const manifest = { files: [{ filename: 'a.md', sha256: hash }] };
  const result = verifyRedirects('/repo', config, fs, manifest);
  assert.equal(result.ok, false);
  assert.equal(result.hashMismatches.length, 1);
  assert.equal(result.missingTargets.length, 1);
  assert.equal(result.unsafeTargets.length, 1);
  assert.equal(result.unmappedLegacy.length, 0);
});

test('CLI returns exit code 2 on unknown command or extra arguments', () => {
  const logs = [];
  const io = { fs: makeMemoryFs(), log: () => {}, error: (m) => logs.push(m) };
  assert.equal(run(['bogus'], io), 2);
  assert.equal(run(['plan', 'extra'], io), 2);
  assert.match(logs[0], /Unknown command/);
});

test('applyPlan reports destination already exists with different bytes', () => {
  const fs = makeSandboxFs({ '{2026百度基金：大小双单app-头条资讯.md': 'version A' });
  const plan = requirePlan(fs);
  const dest = plan.operations[0].destination;
  fs.state.set(`${fs.root}/${dest}`, Buffer.from('version B', 'utf8'));
  const outcome = applyPlan(plan, fs);
  assert.equal(outcome.moved, 0);
  assert.equal(outcome.failures[0].reason, 'DESTINATION_ALREADY_EXISTS');
});

function requirePlan(fs, opts = {}) {
  // Import lazily to keep test helper below usage readable.
  return buildMigrationPlanForTest(fs, opts);
}

import { buildMigrationPlan as buildMigrationPlanForTest } from '../scripts/migrate-content/core.mjs';
