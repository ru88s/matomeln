import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import baseline from '../lib/topic-model.json';
import { loadDataset, newestThreads, prepareThread, type Thread } from './topic-extract-data';
import { fetchJpnkn } from '../lib/jpnkn-api';
import { transform, rankTopics, type Features, type Model } from '../lib/topic-extract';
import { training, resolveThreads, blogPath } from './topic-extract-sources';

async function load({ number, key }: { number: string; key: string }) {
  const { posts, title } = await fetchJpnkn('vyoutuber2', key);
  if (!title.normalize('NFKC').endsWith(number)) throw Error(title);
  const roots = new Set<number>(
    JSON.parse(await readFile(blogPath(number), 'utf8')).articles.map((a: { root: number }) => a.root),
  );
  return prepareThread(number, posts, roots);
}

export function fit(threads: Thread[], lambda: number, keys: (keyof Features)[]) {
  const samples = threads.flatMap((t) =>
    t.samples.map((c) => ({ y: +t.roots.has(c.root), x: keys.map((k) => transform(c.features[k])) })),
  );
  const n = samples.length;
  const mean = keys.map((_, i) => samples.reduce((s, a) => s + a.x[i], 0) / n);
  const scale = mean.map((m, i) =>
    Math.max(0.2, Math.sqrt(samples.reduce((s, a) => s + (a.x[i] - m) ** 2, 0) / n)),
  );
  for (const a of samples) a.x = a.x.map((v, i) => (v - mean[i]) / scale[i]);
  const w = keys.map(() => 0);
  let intercept = Math.log(samples.reduce((s, a) => s + a.y, 0) / n);
  for (let step = 0; step < 300; step++) {
    const g = w.map((v) => v * lambda * n);
    let bias = 0;
    for (const { x, y } of samples) {
      let z = intercept;
      for (let i = 0; i < w.length; i++) z += x[i] * w[i];
      const d = 1 / (1 + Math.exp(-z)) - y;
      bias += d;
      for (let i = 0; i < w.length; i++) g[i] += d * x[i];
    }
    intercept -= (0.4 * bias) / n;
    for (let i = 0; i < w.length; i++) w[i] -= (0.4 * g[i]) / n;
  }
  // The intercept and centering constants cancel when comparing two roots.
  return Object.fromEntries(keys.map((k, i) => [k, w[i] / scale[i]])) as Model;
}
export function measure(t: Thread, m: Model) {
  const top = rankTopics(t.data, m, 10).candidates;
  return {
    near: top.filter((c) => [...t.roots].some((r) => Math.abs(c.root - r) <= 3)).length,
    exact: top.filter((c) => t.roots.has(c.root)).length,
    mean: top.reduce((s, c) => s + c.posts.length, 0) / top.length,
  };
}
async function main() {
  const { values } = parseArgs({
    options: { 'train-n': { type: 'string' }, out: { type: 'string' } },
  });
  const size = values['train-n'];
  const out =
    values.out ?? (size === undefined ? 'lib/topic-model-cv.json' : `lib/topic-model-${Number(size)}.json`);
  if (resolve(out) === resolve('lib/topic-model.json')) throw Error('基準モデルは上書きできません');
  if (size !== undefined) {
    const { pool } = await loadDataset();
    const ids = newestThreads([...pool.keys()], Number(size));
    const model = fit(
      ids.map((id) => pool.get(id)!),
      0.03,
      Object.keys(baseline) as (keyof Features)[],
    );
    if (!Object.values(model).every(Number.isFinite)) throw Error('invalid model');
    await writeFile(out, JSON.stringify(model, null, 2) + '\n');
    console.log(out, ids.join(','));
    return;
  }
  // Original five-thread cross-validation.

  const threads: Thread[] = [];
  for (const source of await resolveThreads(training)) threads.push(await load(source));
  const keys = Object.keys(threads[0].samples[0].features) as (keyof Features)[];
  const genre: (keyof Features)[] = ['agency', 'event', 'announcement', 'goods', 'concert'];
  const context: (keyof Features)[] = [
    'textLength',
    'freshQuote',
    'pause',
    'replyLaughs',
    'substantive',
    'surprise',
  ];
  const base = keys.filter((k) => !genre.includes(k) && !context.includes(k));
  const compact = keys.filter(
    (k) =>
      ![
        'position',
        'early',
        'length',
        'score',
        'density',
        'depth',
        'laughterRate',
        'named',
        'quoteReply',
      ].includes(k),
  );
  const trials = [];
  for (const [variant, set] of Object.entries({
    baseline: base,
    genre: [...base, ...genre],
    context: [...base, ...context],
    full: keys,
    timeless: keys.filter((k) => !['position', 'early'].includes(k)),
    compact,
    reactions: compact.filter((k) => !['agency', 'official', 'broadcast'].includes(k)),
    editorial: compact.filter((k) => !['direct', 'descendants', 'hasReply'].includes(k)),
    balanced: compact.filter((k) => !['agency', 'hasReply', 'image'].includes(k)),
  }))
    for (const lambda of [0.3, 0.1, 0.03, 0.01, 0.003, 0.001]) {
      const models = threads.map((t) =>
        fit(
          threads.filter((o) => o !== t),
          lambda,
          set,
        ),
      );
      for (const bonus of [0, 0.2, 0.4, 0.6, 1]) {
        const folds = threads.map((t, i) =>
          measure(t, { ...models[i], breadth: (models[i].breadth ?? 0) + bonus }),
        );
        trials.push({
          variant,
          set,
          lambda,
          bonus,
          mean: folds.reduce((s, f) => s + f.mean, 0) / folds.length,
          folds,
          near: folds.reduce((s, f) => s + f.near, 0),
          min: Math.min(...folds.map((f) => f.near)),
          exact: folds.reduce((s, f) => s + f.exact, 0),
        });
      }
    }
  trials.sort(
    (a, b) =>
      b.near - a.near ||
      b.min - a.min ||
      Number(b.mean >= 7.2) - Number(a.mean >= 7.2) ||
      b.exact - a.exact ||
      Math.abs(a.mean - 10) - Math.abs(b.mean - 10),
  );
  console.table(
    trials
      .filter((trial, i, all) => all.findIndex((t) => t.variant === trial.variant) === i)
      .map(({ set, folds, ...x }) => ({
        ...x,
        position: set.includes('position'),
        cv: folds.map((f) => f.near + '/' + f.exact).join(' '),
      })),
  );
  const best = trials[0];
  const model = fit(threads, best.lambda, best.set);
  model.breadth = (model.breadth ?? 0) + best.bonus;
  if (!Object.values(model).every(Number.isFinite)) throw Error('invalid model');
  console.table(threads.map((t) => ({ number: t.number, ...measure(t, model) })));
  await writeFile(
    'output/topic-extract-trial/cv.json',
    JSON.stringify(
      {
        variant: best.variant,
        lambda: best.lambda,
        bonus: best.bonus,
        folds: best.folds.map((f, i) => ({ number: threads[i].number, ...f })),
        model,
      },
      null,
      2,
    ),
  );
  await writeFile(out, JSON.stringify(model, null, 2) + '\n');
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
