const fs = require('node:fs');
const assert = require('node:assert/strict');
const test = require('node:test');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: {
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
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
test('4段目も採用、近い話題語のみ追加、子候補統合、元番号順', () => {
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
  const result = extractTopics([...posts.reverse(), post(36, 'ライブ')]);
  assert.equal(result.aboveThreshold, 2);
  assert.equal(result.candidates.length, 1);
  assert.deepEqual(
    result.candidates[0].posts.map((p) => p.id),
    [10, 12, 14, 15, 16, 17, 18, 19],
  );
});
test('14件まで、共通返信を持つ起点は一度だけ', () => {
  const result = extractTopics([
    post(8, '甲'),
    post(9, '乙'),
    ...Array.from({ length: 50 }, (_, i) => post(i + 10, '>>8-9')),
  ]);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].posts.length, 14);
});

test('一覧・DATの改行、実体参照、欠番を保持', () => {
  const { parseSubject, parseDat } = require('../lib/jpnkn-api.ts');
  assert.deepEqual(parseSubject('123.dat<>話題 (2)\r\n'), [{ key: '123', title: '話題', count: 2 }]);
  const result = parseDat('名<><>日<>起点<>話題\n\n名<><>日<>&gt;&gt;1<br />&#x1f600;<>');
  assert.deepEqual(result.posts, [post(1, '起点'), post(3, '>>1\n😀')]);
});

test('近接反応は10件まで。別の起点を越える明示返信は維持', () => {
  const posts = [
    post(10, '雪山登山'),
    post(11, '草'),
    post(12, '雪山すごい'),
    post(13, '別の話'),
    post(14, '>>13'),
    post(15, '>>13'),
    post(16, '雪山の話'),
    post(17, '>>10'),
    post(18, '>>10'),
  ];
  const root = extractTopics(posts).candidates.find((c) => c.root === 10);
  assert.deepEqual(
    root.posts.map((p) => p.id),
    [10, 11, 12, 16, 17, 18],
  );
  const many = extractTopics([
    post(10, '猫'),
    ...Array.from({ length: 15 }, (_, i) => post(i + 11, '草')),
    post(30, '>>10'),
    post(31, '>>10'),
  ]);
  assert.equal(many.candidates.find((c) => c.root === 10).nearby, 10);
});
test('投稿間隔、笑い、深さが加点される', () => {
  const score = (gap, body) =>
    extractTopics(
      ['起点', '>>10 ' + body, '>>10', '>>11'].map((s, i) => ({ ...post(10 + i, s), time: i * gap })),
    ).candidates[0];
  assert.ok(score(1000, '草').score > score(100000, '草').score);
  assert.ok(score(1000, '草').score > score(1000, '通常').score);
  assert.equal(score(1000, '草').depth, 2);
});
test('同じ動画のURL違いでも高得点側を残す', () => {
  const result = extractTopics([
    post(10, 'https://youtu.be/abc?si=test'),
    post(11, '>>10'),
    post(50, 'https://www.youtube.com/watch?v=abc'),
    post(51, '>>50'),
    post(52, '>>50'),
  ]);
  assert.deepEqual(
    result.candidates.map((c) => c.root),
    [50],
  );
});
test('精度の分母は試作、カバー率の分母はブログ', () => {
  const { evaluate } = require('./topic-extract-metrics.ts');
  const { top10 } = evaluate(
    [
      { root: 10, count: 2 },
      { root: 50, count: 1 },
    ],
    [10, 11, 12],
  );
  assert.equal(top10.precision3, '1/2 (50.0%)');
  assert.equal(top10.coverage3, '3/3 (100.0%)');
});
test('Ollamaモックでfew-shot、選別、見出しの検証と生活系を確認', async (t) => {
  const { edit } = require('./topic-extract-trial.ts');
  const { fallbackTitle } = require('../lib/topic-title.ts');
  const posts = [
    post(10, 'にじさんじのダンス'),
    post(11, '>>10 いいね'),
    post(12, '>>11 草'),
    post(13, '別件'),
  ];
  let title = '【にじさんじ】要望通りのダンス来て草',
    prompt;
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.ok(url.endsWith('/api/generate'));
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'gemma4:12b');
    prompt = body.prompt;
    return Response.json({ response: JSON.stringify({ title, summary: 'ダンスの話', ids: [12, 999] }) });
  });
  const result = await edit('スレ', posts);
  assert.equal(result.title, title);
  assert.deepEqual(
    result.posts.map((p) => p.id),
    [10, 11, 12],
  );
  assert.ok((prompt.match(/【/g) || []).length >= 3);
  for (title of ['ニュース', '【にじさんじ】ダンスに反応が集まる', '【にじさんじ】' + '草'.repeat(41)]) {
    assert.equal((await edit('スレ', posts)).title, fallbackTitle(posts, 'vtuber'));
  }
  title = '久しぶりに踊ったら翌日筋肉痛になった';
  assert.equal((await edit('生活', posts, 'life')).title, title);
  assert.doesNotMatch(fallbackTitle(posts, 'life'), /^【/);
});

test('別表記の人物ペアと類似タイトルは上位に統合', () => {
  const { similarTitles } = require('../lib/topic-extract.ts');
  assert.equal(
    similarTitles('【にじさんじ】要望通りのダンス来て草', '【Vtuber】要望通りのダンス来て草！'),
    true,
  );
  const { candidates } = extractTopics([
    post(10, '舞元と葛葉の会話'),
    post(11, '>>10'),
    post(12, '>>10'),
    post(50, 'もりおが舞元啓介にツッコミ'),
    post(51, '>>50'),
    post(52, '>>50'),
    post(53, '>>50'),
  ]);
  assert.deepEqual(
    candidates.map((c) => c.root),
    [50],
  );
});
test('所属が未知ならモデルの選択を許可、既知なら辞書を優先', () => {
  const { chooseTitle, fallbackTitle } = require('../lib/topic-title.ts');
  const title = '【個人勢】これで踊るのか';
  assert.equal(chooseTitle(title, [post(10, 'これで踊るのか')], 'vtuber'), title);
  const known = [post(10, '踊るのか'), post(11, 'ホロライブの企画だよ')];
  assert.match(chooseTitle(title, known, 'vtuber'), /^【ホロライブ】/);
  assert.ok([...fallbackTitle([post(10, '😀'.repeat(55))], 'vtuber')].length <= 40);
});

test('同一人物の別URLと共通の数値表現をまとめ、別件は残す', () => {
  const { sameStory } = require('../lib/topic-extract.ts');
  const original = [post(20, '公式 葉加瀬冬雪 https://x.com/a'), post(21, '>>20 パワー3兆')];
  const other = [post(40, '葉加瀬 冬雪 攻撃力3兆 https://x.com/b'), post(41, '>>40 草')];
  assert.ok(sameStory(original, other));
  assert.ok(!sameStory(original, [post(42, '葉加瀬冬雪の歌枠')]));
  const { candidates } = extractTopics([...original, ...other]);
  assert.equal(candidates.length, 1);
  assert.ok(candidates[0].posts.some((p) => p.id === 40));
});

test('Gemmaが2件だけ選んでも有効な10件まで補完し、親を残す', async (t) => {
  const { edit } = require('./topic-extract-trial.ts');
  const posts = [
    post(20, '歌枠'),
    post(19, '直前の歌枠'),
    ...Array.from({ length: 9 }, (_, i) => post(21 + i, '>>20 歌枠')),
    post(30, '>>29 草'),
  ];
  t.mock.method(global, 'fetch', async (_, options) => {
    assert.match(JSON.parse(options.body).prompt, /約10レス/);
    return Response.json({
      response: JSON.stringify({ title: '【雑談】歌枠やん', summary: '歌', ids: [20, 30, 999] }),
    });
  });
  const result = await edit('スレ', posts);
  assert.deepEqual(
    result.posts.map((p) => p.id),
    [20, 21, 22, 23, 24, 25, 26, 27, 29, 30],
  );
});

test('返信なしの引用もVTuber用ランキングで保持し、負の旧スコアでも有限値を返す', () => {
  const { predict } = require('../lib/topic-extract.ts');
  const posts = [post(20, '一言\n投稿者 @author (2026/12/01) https://x.com/author/status/2')];
  assert.equal(extractTopics(posts).candidates.length, 0);
  const [candidate] = extractTopics(posts, true).candidates;
  assert.equal(candidate.root, 20);
  assert.ok(Number.isFinite(candidate.score));
  assert.equal(predict({ score: -1.5 }, { score: 1 }), 0);
});
test('公式告知は別件への返信を避け、アンカーなしの共通語反応6件を補う', () => {
  const posts = [
    post(20, '公式 星屑演奏会 https://x.com/a/status/1'),
    post(21, '別件'),
    post(22, '>>21 星屑演奏会'),
    ...Array.from({ length: 6 }, (_, i) => post(55 + i, '星屑演奏会楽しみ')),
  ];
  const a = extractTopics(posts, true).candidates.find((c) => c.root === 20);
  assert.deepEqual(
    a.posts.map((p) => p.id),
    [20, 55, 56, 57, 58, 59, 60],
  );
});

test('引用直後の短い反応と同じ話題の連続レスを拾い、語彙の連鎖と別件を止める', () => {
  const posts = [
    '星屑演奏会 @author (2026/12/01) https://x.com/author/status/2',
    '草',
    'えぇ…',
    '星屑演奏会でオルガン使うのか',
    'オルガンなら教会音楽だな',
    '教会音楽といえば海外旅行',
    '野球の結果に草',
    '草',
  ].map((body, i) => post(20 + i, body));
  const root = extractTopics(posts, true).candidates.find((c) => c.root === 20);
  assert.deepEqual(
    root.posts.map((p) => p.id),
    [20, 21, 22, 23, 24],
  );
});

test('告知と返信の特徴量はURLや別件の草を除外する', () => {
  const { prepareTopics } = require('../lib/topic-extract.ts');
  const posts = [
    post(20, 'ホロライブ 新衣装お披露目 https://example.com/グッズ'),
    post(21, '別件で草'),
    post(22, '>>20 えぇ！？'),
  ];
  const f = prepareTopics(posts, true).rows[0].features;
  assert.deepEqual(
    [f.agency, f.announcement, f.concert, f.goods, f.replyLaughs, f.surprise],
    [1, 1, 0, 0, 0, 1],
  );
});

test('引用から90秒超または連番でない短い反応は補わない', () => {
  const first = { ...post(20, '星屑演奏会 @author (2026/12/01) https://x.com/author/status/2'), time: 100 };
  for (const reaction of [{ ...post(21, '草'), time: 90101 }, post(22, 'えぇ…')]) {
    assert.deepEqual(extractTopics([first, reaction], true).candidates[0].posts, [first]);
  }
});
