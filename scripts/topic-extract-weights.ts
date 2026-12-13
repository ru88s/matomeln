import { writeFile } from 'node:fs/promises';
import { main as evaluate } from './topic-extract-eval';
import { holdout } from './topic-extract-sources';
import { directory } from './topic-extract-trial';

async function compare(n: number) {
  const modelFile = n === 5 ? 'lib/topic-model.json' : `lib/topic-model-${n}.json`;
  const results = await evaluate(
    ['--threads', holdout.join(','), '--rerank=none', '--model-file', modelFile],
    `${directory}/weights-${n}`,
  );
  if (results.length !== holdout.length) throw Error('評価が未完了です');
  const threads = results.map(({ number, articles, targetCount }, i) => {
    if (number !== holdout[i] || articles.length !== 10) throw Error('評価対象の不一致 ' + number);
    return {
      number,
      near: articles.filter((a) => a.matches.length).length,
      exact: articles.filter((a) => a.matches.some((m) => m.root === a.root)).length,
      covered: new Set(articles.flatMap((a) => a.matches.map((m) => m.url))).size,
      targetCount,
      posts: articles.reduce((s, a) => s + a.count, 0),
      count: articles.length,
    };
  });
  const sum = (key: keyof Omit<(typeof threads)[number], 'number'>) =>
    threads.reduce((s, t) => s + t[key], 0);
  const total = {
    number: '合計',
    near: sum('near'),
    exact: sum('exact'),
    covered: sum('covered'),
    targetCount: sum('targetCount'),
    posts: sum('posts'),
    count: sum('count'),
  };
  const metrics = (row: typeof total) => ({
    ...row,
    coverage: row.covered / row.targetCount,
    mean: row.posts / row.count,
  });
  return { n, modelFile, threads: threads.map(metrics), total: metrics(total) };
}

async function main() {
  const baseline = await compare(5);
  const rows = [{ ...baseline, worse: 0 }];
  for (const n of [20, 30, 41]) {
    const result = await compare(n);
    const worse = result.threads.filter((t, i) => t.near < baseline.threads[i].near).length;
    rows.push({ ...result, worse });
  }
  const reproduced = baseline.total.near === 26 && baseline.total.exact === 25;
  const winner =
    rows
      .filter((r) => r.total.near > baseline.total.near && r.worse <= 1)
      .sort((a, b) => b.total.near - a.total.near || b.n - a.n)[0] ?? rows[0];
  const report = { rerank: 'none', reproduced, selection: winner.modelFile, rows };
  const html = `<!doctype html><html lang="ja"><meta charset="utf-8"><title>学習スレ数と抽出精度</title>
<style>body{font:16px/1.6 system-ui;color:#183048;max-width:900px;margin:2em auto}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td,th{text-align:right;padding:.45em;border-bottom:1px solid #ccd6df}tr:last-child{background:#e4f2f4;font-weight:bold}</style>
<h1>学習スレ数と抽出精度</h1><p>各上位10件・再ランクなし。基準26/40・完全25/40の再現 ${reproduced ? 'あり' : 'なし'}。判定結果 ${winner.modelFile}</p>
<table><thead><tr><th>学習数</th><th>スレ</th><th>近接 ±3</th><th>完全</th><th>記事カバー率 ±3</th><th>平均レス</th><th>悪化スレ数</th></tr></thead>
${rows
  .map(
    (r) =>
      `<tbody>${[...r.threads, r.total]
        .map(
          (t) => `<tr><td>${r.n}</td><th>${t.number}</th>
<td>${t.near}/${t.count}</td><td>${t.exact}/${t.count}</td><td>${t.covered}/${t.targetCount} (${(100 * t.coverage).toFixed(1)}%)</td>
<td>${t.mean.toFixed(2)}</td><td>${t === r.total ? r.worse : ''}</td></tr>`,
        )
        .join('')}</tbody>`,
  )
  .join('')}</table></html>`;
  await writeFile(directory + '/weights_compare.json', JSON.stringify(report, null, 2) + '\n');
  await writeFile(directory + '/weights_compare.html', html);
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
