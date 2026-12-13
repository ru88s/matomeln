const fs = require('node:fs');
const assert = require('node:assert/strict');
const test = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText,
    filename,
  );
const { anchors, extractTopics } = require('../lib/topic-extract.ts');
const post = (id, body) => ({ id, body });

test('全角・範囲・重複・未来への参照', () => {
  assert.deepEqual(anchors('＞＞４－６ >>5 >>9-999999999 >>0', 10), [4, 5, 6, 9, 10]);
});
test('リンク加点、テンプレ・AA・荒らし除外', () => {
  const input = [
    'https://x.com/a',
    'テンプレ',
    '次スレ',
    '荒らし',
    '│　│\n'.repeat(6),
    'https://youtu.be/abc',
    '画像 https://i.imgur.com/a.png',
    '普通',
  ];
  const posts = input.map((body, i) => post(i + 1, body));
  posts.push(post(11, '>>1-6 >>8 >>8'), post(12, '>>1-5'), post(13, '>>7'));
  assert.deepEqual(
    extractTopics(posts).candidates.map((c) => c.root),
    [6, 7],
  );
});
test('3段まで、近い話題語のみ追加、子候補統合、元番号順', () => {
  const posts = [
    '歌枠ライブ',
    '別件',
    'ライブ',
    '>>11 ライブ',
    '>>10',
    '>>10',
    '>>14',
    '>>14',
    '>>16',
    '>>18',
  ].map((s, i) => post(i + 10, s));
  const result = extractTopics([...posts.reverse(), post(30, 'ライブ')]);
  assert.equal(result.aboveThreshold, 2);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(
    result.candidates[0].posts.map((p) => p.id),
    [10, 12, 14, 15, 16, 17, 18],
  );
});
test('40件まで、共通返信を持つ起点は一度だけ', () => {
  const result = extractTopics([
    post(8, '甲'),
    post(9, '乙'),
    ...Array.from({ length: 50 }, (_, i) => post(i + 10, '>>8-9')),
  ]);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].posts.length, 40);
});

test('一覧・DATの改行、実体参照、欠番を保持', () => {
  const { parseSubject, parseDat } = require('../lib/jpnkn-api.ts');
  assert.deepEqual(parseSubject('123.dat<>話題 (2)\r\n'), [{ key: '123', title: '話題', count: 2 }]);
  const result = parseDat('名<><>日<>起点<>話題\n\n名<><>日<>&gt;&gt;1<br />&#x1f600;<>');
  assert.deepEqual(result.posts, [post(1, '起点'), post(3, '>>1\n😀')]);
});
