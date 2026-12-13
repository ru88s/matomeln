const assert = require('node:assert/strict');
const test = require('node:test');
const { chooseTitle, fallbackTitle, group, titlePrompt, completeTopicSelection } = require('../lib/topic-title.ts');
const anchors = (body, max) => [...body.matchAll(/>>(\d+)/g)].map((m) => Number(m[1])).filter((id) => id <= max);
const posts = (...lines) => lines.map((body, i) => ({ id: 10 + i, body }));

test('起点の人物を優先して所属を復元し、直接返信の別名も参照する', () => {
  assert.equal(group(posts('アンジュの配信', '>>10 ホロライブも見たい')), 'にじさんじ');
  assert.equal(group(posts('画像', 'ホロライブの話', '>>10 日ちょまの顔が見える')), 'にじさんじ');
  for (const [name, label] of [
    ['ねるちゃん', 'ななしいんく'],
    ['渋ハル', 'ネオポルテ'],
    ['紫宮', 'ぶいすぽ'],
    ['パトラ', '個人勢'],
    ['ひよクロ', 'ひよクロ'],
  ])
    assert.equal(group(posts(name)), label);
});

test('名前・所属・ID・日時が連結された見出しは起点の短い引用へ戻す', () => {
  const source = posts(
    '湖南みあ🍌🧡ななしいんく @Mia_Konan (2026/12/09 18:02:52)\n【旦那募集】オムハヤシ作れます\nhttps://x.com/example',
    '>>10 ハヤシかぁ…',
  );
  const quote = '【ななしいんく】湖南みあ「オムハヤシ作れます」';
  assert.equal(fallbackTitle(source, 'vtuber'), quote);
  for (const invalid of [
    '湖南みあ🍌🧡ななしいんく 【旦那募集】オムハヤシ作れます',
    '湖南みあ @Mia_Konan',
    '料理配信 12月9日',
    '料理配信 12/9',
    'オムハヤシについて',
    'オムハヤシに反響を呼ぶ',
    '湖南みあ【旦那募集】',
    '湖南みあ�',
    '料理の',
  ])
    assert.equal(chooseTitle('【ななし】' + invalid, source, 'vtuber'), quote);
  assert.equal(
    chooseTitle('【ななし】みあち「オムハヤシ作れます」', source, 'vtuber'),
    '【ななしいんく】みあち「オムハヤシ作れます」',
  );
});

test('汎用ラベル、重複語尾を補正し、プロンプトにも悪い例を含める', () => {
  const source = posts('カトリーナの衣装', '>>10 これはやばすぎて草');
  assert.equal(
    chooseTitle('【Vtuber】これはやばすぎて草草', source, 'vtuber'),
    '【にじさんじ】これはやばすぎて草',
  );
  assert.equal(chooseTitle('【にじさんじ】似合うやんやん！', source, 'vtuber'), '【にじさんじ】似合うやん！');
  assert.match(chooseTitle('【Vtuber】猫が寝た', posts('猫が寝た'), 'vtuber'), /^【雑談】/);
  assert.match(titlePrompt(source, 'vtuber'), /悪い例/);
});

test('LLM後補完は同じ話題の返信を10件まで追加し、別話題や単なる近接を除く', () => {
  const source = posts(
    'アンジュの新衣装',
    '>>10 アンジュかわいい',
    ...Array.from({ length: 10 }, () => '>>10 アンジュの衣装いいね'),
    '>>10 野球の話',
    'アンジュについてアンカーなしの別の話',
  );
  const result = completeTopicSelection(source, [11, 999], anchors, true);
  assert.equal(result.length, 10);
  assert.deepEqual(result.map((post) => post.id), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  const sparse = posts('アンジュの新衣装', '>>10 かわいい', '>>10 野球の話', '別の雑談');
  assert.deepEqual(completeTopicSelection(sparse, [11], anchors, true).map((p) => p.id), [10, 11]);
});

test('選択済みレスの親を復元し、無関係なアンカーや生活系の自動補完をしない', () => {
  const source = posts('アンジュの衣装', '>>10 アンジュ素敵', '>>11 これは好き', '>>12 アンジュ最高');
  assert.deepEqual(completeTopicSelection(source, [12], anchors, false).map((p) => p.id), [10, 11, 12]);
  assert.deepEqual(completeTopicSelection(source, [12], anchors, true).map((p) => p.id), [10, 11, 12, 13]);
  const unrelated = posts('アンジュの衣装', '別の話', '>>11 アンジュの話');
  assert.deepEqual(completeTopicSelection(unrelated, [], anchors, true).map((p) => p.id), [10]);
});
