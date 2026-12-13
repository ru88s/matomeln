import { newestThreads } from './topic-extract-data';
import { indexRoots } from './topic-extract-blog';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eligible, subsets } from './topic-extract-curve';
import { holdout, training } from './topic-extract-sources';

test('評価スレ4本と10648を除外し、10639と現行の学習スレは許可する', () => {
  assert.deepEqual(holdout, ['10641', '10642', '10640', '10638']);
  for (const n of [...holdout, '10648', '10599', '10649', '010639']) assert.equal(eligible(n), false);
  for (const n of ['10600', '10637', '10639', ...training]) assert.equal(eligible(n), true);
});

test('部分集合は重複がなく、入力順によらず再現でき、学習可能なスレだけを含む', () => {
  const input = [...Array.from({ length: 49 }, (_, i) => String(10600 + i)), ...training];
  for (const n of [5, 10, 15, 20]) {
    const samples = subsets(input, n);
    assert.deepEqual(samples, subsets([...input].reverse(), n));
    assert.equal(new Set(samples.map((ids) => ids.join(','))).size, 3);
    for (const ids of samples) {
      assert.equal(ids.length, n);
      assert.equal(new Set(ids).size, n);
      assert.ok(ids.every((id) => !holdout.includes(id) && id !== '10648'));
    }
  }
});

test('母集団とNが同じなら1回だけ、足りなければ試行しない', () => {
  assert.deepEqual(subsets([...training, ...holdout], 5), [training]);
  assert.deepEqual(subsets(training, 10), []);
});

test('一覧の各記事で先頭レスだけを抽出し、日時・IDの欠落を次のレスで補わない', () => {
  const stamp = '2026/11/21(土) 20:01:12.90 ID:JC67vaMI';
  const article = (id: number, header: string) =>
    `<h1 class="article-title"><a href="https://vtuber-matomeruyon.blog.jp/archives/${id}.html">記事</a></h1>
    <dt>カテゴリ:</dt><dt>348 <b>名無しさん</b>[sage] ${header}</dt><dd>本文</dd><dt>350 名無しさん ${stamp}</dt>`;
  const roots = indexRoots(article(1, '') + article(2, stamp));
  assert.deepEqual(roots, [
    { url: 'https://vtuber-matomeruyon.blog.jp/archives/2.html', title: '記事', root: 348, stamp },
  ]);
});

test('新しい順の20・30・41本に評価4本と10648は入らず、41本で全件を使う', () => {
  const ids = Array.from({ length: 49 }, (_, i) => String(10600 + i))
    .filter((id) => !['10630', '10633', '10639'].includes(id));
  const expected = ids.filter((id) => ![...holdout, '10648'].includes(id)).reverse();
  assert.equal(expected.length, 41);
  for (const n of [20, 30, 41]) {
    assert.deepEqual(newestThreads([...ids, ...training], n), expected.slice(0, n));
  }
  assert.throws(() => newestThreads(ids, 42));
});
