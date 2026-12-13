import { readFile, writeFile } from 'node:fs/promises';
import { fetchJpnkn } from '../lib/jpnkn-api';
import { extractTopics, sameStory, similarTitles } from '../lib/topic-extract';
import { fallbackTitle } from '../lib/topic-title';
import { evaluate } from './topic-extract-metrics';
import { directory, escapeHtml as h } from './topic-extract-trial';
import model from '../lib/topic-model.json';
import { training, holdout, blogPath, ensureBlogs, resolveThreads } from './topic-extract-sources';

type Target = { root: number; title: string; url: string };
async function load({ number, key }: { number: string; key: string }) {
  const thread = await fetchJpnkn('vyoutuber2', key);
  if (!thread.title.normalize('NFKC').endsWith(number)) throw Error('スレ名不一致 ' + thread.title);
  const targets: Target[] = JSON.parse(await readFile(blogPath(number), 'utf8')).articles;
  if (holdout.includes(number) && targets.length < 20) throw Error(number + ' の記事が20件未満です');
  return { number, key, thread, targets };
}

function measure({ number, key, thread, targets }: Awaited<ReturnType<typeof load>>) {
  const top = extractTopics(thread.posts, true)
    .candidates.slice(0, 10)
    .map(({ root, posts }) => ({
      root,
      posts,
      title: fallbackTitle(posts, 'vtuber'),
      count: posts.length,
    }));
  const { top10, mean10, tenOrMore10 } = evaluate(
    top,
    targets.map((a) => a.root),
  );
  const articles = top.map((a, i) => ({
    ...a,
    duplicateOf: top.slice(0, i).find((b) => similarTitles(a.title, b.title) || sameStory(a.posts, b.posts))
      ?.root,
    matches: targets
      .filter((b) => Math.abs(b.root - a.root) <= 3)
      .sort((x, y) => Math.abs(x.root - a.root) - Math.abs(y.root - a.root)),
  }));
  const metrics = {
    区分: training.includes(number) ? 'train' : holdout.includes(number) ? 'holdout' : '参考',
    DAT: thread.posts.length,
    近接: top10.precision3,
    完全: top10.precision,
    カバー率: top10.coverage3,
    平均: mean10,
    '10以上': tenOrMore10,
    '8未満': top.filter((a) => a.count < 8).length,
    重複: articles.filter((a) => a.duplicateOf !== undefined).length,
    'U+FFFD': (JSON.stringify(top).match(/\uFFFD/g) ?? []).length,
  };
  return { number, key, metrics, articles };
}

async function cvTable() {
  const raw = await readFile(directory + '/cv.json', 'utf8').catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  const cv = raw && JSON.parse(raw);
  if (!cv || JSON.stringify(cv.model) !== JSON.stringify(model)) return '<p>現モデルのCV記録なし</p>';
  const folds: { number: string; near: number; exact: number; mean: number }[] = cv.folds;
  const total = (key: 'near' | 'exact') => folds.reduce((s, f) => s + f[key], 0);
  return `<h2>交差検証（4スレで学習、1スレで検証）</h2>
  <p>${h(cv.variant)} · λ=${cv.lambda} · 件数加点 ${cv.bonus}。設定選択に使用。近接 ${total('near')}/50、完全 ${total('exact')}/50。</p>
  <table><tr><th>検証スレ</th><th>近接/10</th><th>完全/10</th><th>平均レス</th></tr>
  ${folds.map((f) => `<tr><td>${f.number}</td><td>${f.near}</td><td>${f.exact}</td><td>${f.mean}</td></tr>`).join('')}</table>`;
}

async function main() {
  const args = process.argv.slice(2);
  const threads = (await resolveThreads(args.length ? args : [...training, ...holdout])).filter(
    (t) => t.number !== '10648',
  );
  console.log('10648 進行中のため除外');
  if (!threads.length) return;
  await ensureBlogs(threads);
  const cv = await cvTable();
  // Finish all network reads before scoring either holdout.
  const inputs = [];
  for (const thread of threads) {
    if (inputs.length) await new Promise((resolve) => setTimeout(resolve, 750));
    inputs.push(await load(thread));
  }
  const results = inputs.map(measure);
  console.table(Object.fromEntries(results.map((r) => [r.number, r.metrics])));
  const html = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>起点と見出しの比較</title>
<style>body{max-width:1160px;margin:auto;padding:2rem;font:16px/1.7 system-ui;color:#192f42}table{border-collapse:collapse;white-space:nowrap;width:100%}th,td{padding:.6rem;border-bottom:1px solid #ccd}th{background:#edf7f7}td{text-align:right}section{overflow:auto}a{color:#006566}article{padding:1rem 0;border-bottom:1px solid #ccd}p{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}</style>
<h1>上位10本の比較 · LLMなし</h1><p>10648 進行中のため除外</p><p>近接とカバー率は±3レス。カバー率の分母は収集した記事数。重複は自動判定。見出しは抽出例。</p>
${cv}
${[...new Set(results.map((r) => r.metrics.区分))]
  .map(
    (
      kind,
    ) => `<h2>${kind === 'train' ? '学習5スレ（再学習後）' : kind === 'holdout' ? 'ホールドアウト（未学習）' : '参考'}</h2><section><table><tr><th>スレ</th>${Object.keys(
      results[0].metrics,
    )
      .map((k) => '<th>' + k + '</th>')
      .join('')}</tr>
${results
  .filter((r) => r.metrics.区分 === kind)
  .map(
    (r) =>
      `<tr><td><a href="#t${r.number}">${r.number}</a></td>${Object.values(r.metrics)
        .map((v) => '<td>' + v + '</td>')
        .join('')}</tr>`,
  )
  .join('')}</table></section>`,
  )
  .join('')}
${results
  .map(
    (r) =>
      `<h2 id="t${r.number}">${r.number}</h2>${r.articles
        .map(
          (
            a,
          ) => `<article><strong>#${a.root} ${h(a.title)}</strong> ${a.duplicateOf ? '重複候補 #' + a.duplicateOf : ''}<br>
${a.matches.map((m) => `対象 #${m.root} ${h(m.title)}`).join('<br>') || '近接なし'}
<details><summary>${a.count}レス</summary>${a.posts.map((p) => `<p>#${p.id} ${h(p.body)}</p>`).join('')}</details></article>`,
        )
        .join('')}`,
  )
  .join('')}</html>`;
  await writeFile(directory + '/summary.html', html);
  await writeFile(directory + '/summary.json', JSON.stringify(results, null, 2));
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
