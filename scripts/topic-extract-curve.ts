import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { parseDat } from '../lib/jpnkn-api';
import type { Features, Model } from '../lib/topic-extract';
import baselineModel from '../lib/topic-model.json';
import { holdout, training } from './topic-extract-sources';
import { fit, measure, prepareThread, type Thread } from './topic-extract-train';

const fixtures = 'fixtures/topic-extract';
const output = 'output/topic-extract-trial';
const seed = 20261213;
const lambda = 0.03;
const sizes = [5, 10, 15, 20];
const denominator = holdout.length * 10;

export function eligible(number: string) {
  return (
    /^106\d{2}$/.test(number) &&
    !holdout.includes(number) &&
    (Number(number) <= 10637 || number === '10639' || training.includes(number))
  );
}

// Sample without replacement within a run. Ignore duplicate combinations, even in different orders.
export function subsets(numbers: string[], n: number) {
  const pool = [...new Set(numbers.filter(eligible))].sort();
  if (pool.length < n) return [];
  const samples = new Map<string, string[]>();
  let state = seed + n;
  for (let attempt = 0; attempt < 100 && samples.size < 3; attempt++) {
    const shuffled = [...pool];
    for (let i = 0; i < n; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = i + Math.floor((state / 2 ** 32) * (pool.length - i));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const ids = shuffled.slice(0, n).sort();
    samples.set(ids.join(','), ids);
    if (pool.length === n) break;
  }
  return [...samples.values()];
}

type Labels = { key: string; articles: { root: number }[] };
async function labels(dir: string, number: string): Promise<Labels> {
  const blog = JSON.parse(await readFile(`${dir}/blog_${number}.json`, 'utf8'));
  if (!/^\d+$/.test(blog.key) || !Array.isArray(blog.articles))
    throw Error(`${number} の記事データが不正です`);
  return blog;
}

async function load(dir: string, number: string, blog: Labels) {
  const dat = await readFile(`${dir}/${number}.dat`);
  const { posts, title } = parseDat(new TextDecoder('shift_jis').decode(dat));
  if (title.normalize('NFKC').replace(/\s/g, '').toLowerCase() !== 'なんjvyoutuber部' + number)
    throw Error(`${number} のDATが別スレです: ${title}`);
  const roots = new Set(blog.articles.map((a) => a.root));
  if (![...roots].every((r) => Number.isInteger(r) && r > 0 && r <= 1000))
    throw Error(`${number} の起点番号が不正です`);
  return prepareThread(number, posts, roots);
}

function evaluate(model: Model, numbers: string[], evaluation: Thread[]) {
  if (!Object.values(model).every(Number.isFinite)) throw Error('学習済み重みに非有限値があります');
  const threads = evaluation.map((t) => ({ number: t.number, ...measure(t, model) }));
  const percent = (metric: 'near' | 'exact') =>
    (100 * threads.reduce((sum, t) => sum + t[metric], 0)) / denominator;
  return { numbers, threads, near: percent('near'), exact: percent('exact'), model };
}

function summarize(n: number, runs: ReturnType<typeof evaluate>[]) {
  const stats = (metric: 'near' | 'exact') => {
    const values = runs.map((r) => r[metric]);
    return {
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      min: Math.min(...values),
      max: Math.max(...values),
    };
  };
  return { n, near: stats('near'), exact: stats('exact'), runs };
}

type Row = ReturnType<typeof summarize>;
function html(baseline: Row, rows: Row[]) {
  const x = (n: number) => 70 + (n - 5) * 30;
  const y = (percent: number) => 235 - 2 * percent;
  const series = (metric: 'near' | 'exact', color: string) => {
    const points = rows.map((r) => `${x(r.n)},${y(r[metric].mean)}`).join(' ');
    return `<g stroke="${color}" fill="${color}">
    <path d="M70 ${y(baseline[metric].mean)}h450" stroke-dasharray="5 5"/>
    <polyline points="${points}" stroke-width="2.5" fill="none"/>
    ${rows.map((r) => `<circle cx="${x(r.n)}" cy="${y(r[metric].mean)}" r="4"/>`).join('')}</g>`;
  };
  const cells = ({ mean, min, max }: Row['near']) =>
    [mean, min, max].map((v) => `<td>${v.toFixed(1)}%</td>`).join('');
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>起点レスの学習曲線</title><style>
body{font:16px/1.6 system-ui;max-width:850px;margin:auto;padding:1rem;color:#203042}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{border-bottom:1px solid #ccd5e0;padding:.4em;text-align:right}
svg{max-width:100%}text{fill:#456;font-size:13px}.scroll{overflow:auto}</style>
<h1>起点レスの学習曲線</h1><p>評価スレ ${holdout.join('・')} の上位10件ずつ、計${denominator}件。実線は平均、破線は現行モデル。</p>
<strong style="color:#0067ae">近接（±3）</strong>　<strong style="color:#b04510">完全一致</strong>
<svg viewBox="0 0 570 285" role="img" aria-label="学習スレ数と一致率">
${[0, 25, 50, 75, 100].map((v) => `<text x="10" y="${y(v) + 5}">${v}%</text><path d="M70 ${y(v)}h450" stroke="#dde3ea"/>`).join('')}
${sizes.map((n) => `<text x="${x(n)}" y="255" text-anchor="middle">${n}</text>`).join('')}
<text x="295" y="280" text-anchor="middle">学習スレ数</text>${series('near', '#0067ae')}${series('exact', '#b04510')}</svg>
<div class="scroll"><table><thead><tr><th rowspan="2">学習スレ数</th><th rowspan="2">試行数</th><th colspan="3">近接（±3）</th><th colspan="3">完全一致</th></tr>
<tr>${'<th>平均</th><th>最小</th><th>最大</th>'.repeat(2)}</tr></thead>
<tbody>${[baseline, ...rows].map((r) => `<tr><th>${r === baseline ? '現行 ' : ''}${r.n}</th><td>${r.runs.length}</td>${cells(r.near)}${cells(r.exact)}</tr>`).join('')}</tbody></table></div>
<p>現行モデルは10643〜10647で学習。各スレ数で最大3通りの異なる組み合わせを抽出（シード ${seed}）。</p></html>`;
}

async function main() {
  const evaluation: Thread[] = [];
  const usedKeys = new Set<string>();
  for (const number of holdout) {
    const blog = await labels(fixtures, number);
    usedKeys.add(String(blog.key));
    evaluation.push(await load(fixtures, number, blog));
  }
  const dir = fixtures + '/curve';
  const pool = new Map<string, Thread>();
  for (const file of (await readdir(dir)).sort()) {
    const number = file.match(/^blog_(\d+)\.json$/)?.[1];
    if (!number || !eligible(number)) continue;
    const blog = await labels(dir, number);
    if (blog.articles.length < 10) continue;
    if (usedKeys.has(String(blog.key))) throw Error(`${number} のDATキーが重複しています`);
    usedKeys.add(String(blog.key));
    pool.set(number, await load(dir, number, blog));
  }
  const numbers = [...pool.keys()];
  const baseline = summarize(training.length, [evaluate(baselineModel, training, evaluation)]);
  const rows: Row[] = [];
  // Freeze the deployed compact feature set and regularization across all sizes.
  const features = Object.keys(baselineModel) as (keyof Features)[];
  for (const n of sizes) {
    const runs = subsets(numbers, n).map((ids) => {
      const model = fit(
        ids.map((id) => pool.get(id)!),
        lambda,
        features,
      );
      return evaluate(model, ids, evaluation);
    });
    if (runs.length) rows.push(summarize(n, runs));
  }
  if (!rows.length) throw Error('学習可能なスレが5本未満です');
  const report = { numbers, holdout, denominator, unit: 'percent', seed, lambda, baseline, rows };
  await mkdir(output, { recursive: true });
  await writeFile(output + '/curve.json', JSON.stringify(report, null, 2) + '\n');
  await writeFile(output + '/curve.html', html(baseline, rows));
  console.table(
    [baseline, ...rows].map((r) => ({ n: r.n, runs: r.runs.length, near: r.near.mean, exact: r.exact.mean })),
  );
}

if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
