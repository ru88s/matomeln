const assert = require('node:assert/strict');
const test = require('node:test');
const { chooseTitle, fallbackTitle, group, titlePrompt } = require('../lib/topic-title.ts');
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
