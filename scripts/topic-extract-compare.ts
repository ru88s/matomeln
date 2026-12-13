import { readFileSync, writeFileSync } from 'node:fs';
import { directory, escapeHtml as h } from './topic-extract-trial';
import { benchmark } from './topic-extract-metrics';
import type { Post } from '../lib/topic-extract';

type Item = { root: number; title: string; url: string; count: number; chars: number; excerpt: string };
type Trial = {
  thread: { title: string; key: string };
  articles: { root: number; title: string; posts: Post[] }[];
  candidateCount: number;
  ranking: { root: number; count: number }[];
};
const trial: Trial = JSON.parse(readFileSync(directory + '/trial.json', 'utf8'));
const blog: { key: string; articles: Item[] } = JSON.parse(readFileSync(directory + '/blog.json', 'utf8'));
if (!blog.articles.length || trial.thread.key !== blog.key)
  throw Error('比較対象のスレキーまたは記事数を確認してください');
const generated: Item[] = trial.articles.map(({ root, title, posts }) => ({
  root,
  title,
  url: 'trial.html#r' + root,
  count: posts.length,
  chars: posts.reduce((n, p) => n + [...p.body].length, 0),
  excerpt: [...posts[0].body].slice(0, 100).join(''),
}));
function cells(a?: Item) {
  if (!a) return '<td colspan="3">—</td>';
  return `<td><a href="${h(a.url)}">#${a.root}　${h(a.title)}</a><p>${h(a.excerpt)}</p></td>
    <td>${a.count}</td><td>${(a.chars / a.count).toFixed(1)}<br>計 ${a.chars}</td>`;
}
const used = new Set<number>();
let exact = 0,
  near = 0;
const rows = blog.articles
  .sort((a, b) => a.root - b.root)
  .map((article) => {
    const distance = (a: Item) => Math.abs(a.root - article.root);
    const closest = [...generated].sort((a, b) => distance(a) - distance(b))[0];
    const match = closest && distance(closest) <= 3 ? closest : undefined;
    let label = '未検出';
    if (match) {
      used.add(match.root);
      if (distance(match) === 0) {
        exact++;
        label = '一致';
      } else {
        near++;
        label = '近接 ±' + distance(match);
      }
    }
    return `<tr>${cells(article)}<th class="${match ? 'hit' : ''}">${label}</th>${cells(match)}</tr>`;
  });
for (const a of generated)
  if (!used.has(a.root)) rows.push(`<tr>${cells()}<th>試作のみ</th>${cells(a)}</tr>`);
const rate = (n: number) =>
  n + '/' + blog.articles.length + '（' + ((100 * n) / blog.articles.length).toFixed(1) + '%）';
const summary = `起点一致 ${rate(exact)}　近接込み ${rate(exact + near)}`;
const evaluation = benchmark(directory, trial.thread.key, trial.ranking);
const scores = Object.entries(evaluation ?? {})
  .map(([label, v]) =>
    v
      ? `<p>${label === 'before' ? '旧' : '新'} ｜ 上位10 精度 ${v.top10.precision} → ±3込み ${v.top10.precision3} ｜ カバー率 ${v.top10.coverage} → ${v.top10.coverage3} ｜ 上位25 カバー率 ${v.top25.coverage} → ${v.top25.coverage3} ｜ 平均 ${v.mean10}レス、10レス以上 ${v.tenOrMore10}本</p>`
      : '',
  )
  .join('');
console.log(summary, evaluation);
writeFileSync(
  directory + '/compare.html',
  `<!doctype html><html lang="ja"><meta charset="utf-8"><title>話題の比較</title>
<style>body{font:15px/1.6 system-ui;margin:3%;color:#21334a}table{border-collapse:collapse;width:100%;min-width:920px}thead{position:sticky;top:0;background:#21334a;color:white}td,th{padding:12px;border:1px solid #ccd6dc}td{max-width:320px;overflow-wrap:anywhere}td p{font-size:13px;margin:.4em 0}tr:nth-child(even){background:#f3f7fa}.hit,h2{background:#daf5eb;color:#165a4b}h2{padding:14px}a{color:#165291}</style>
<h1>${h(trial.thread.title)} ｜ 話題の比較</h1><h2>選別前の起点評価</h2>${scores}<h2>掲載分のカバー率　${summary}</h2>
<p>重複除外後 ${trial.candidateCount}候補のうち掲載した${generated.length}本と比較。対象記事ごとに最も近い起点を表示。±3以内は別話題の可能性があり、同じ試作を複数行に表示する場合があります。</p>
<p>文字数はレス本文のみ。比較先の集計には他スレからの追記も含みます。</p>
<table><thead><tr>${['まとめるよん', '試作'].map((s) => `<th>${s} ｜ 起点・話題</th><th>レス数</th><th>平均文字数<br>総文字数</th>`).join('<th>判定</th>')}</tr></thead><tbody>${rows.join('')}</tbody></table></html>`,
);
