import { existsSync, readFileSync } from 'node:fs';

type Sample = { root: number; count: number };
// da740af, 10644. Only used for evaluation after ranking.
const previous: Sample[] = [
  [568, 10],
  [600, 9],
  [475, 4],
  [497, 8],
  [660, 4],
  [110, 3],
  [259, 3],
  [278, 3],
  [398, 5],
  [407, 6],
  [424, 4],
  [485, 4],
  [545, 3],
  [634, 4],
  [668, 3],
  [688, 4],
  [728, 3],
  [951, 3],
  [585, 5],
  [4, 6],
  [11, 2],
  [30, 2],
  [103, 2],
  [106, 4],
  [123, 4],
].map(([root, count]) => ({ root, count }));

export function evaluate(samples: Sample[], targets: number[]) {
  const ten = samples.slice(0, 10);
  const rate = (from: number[], to: number[], distance: number) => {
    const hits = from.filter((id) => to.some((other) => Math.abs(id - other) <= distance)).length;
    return from.length
      ? hits + '/' + from.length + ' (' + ((100 * hits) / from.length).toFixed(1) + '%)'
      : '—';
  };
  const metrics = [10, 25].map((n) => {
    const roots = samples.slice(0, n).map((s) => s.root);
    return {
      precision: rate(roots, targets, 0),
      precision3: rate(roots, targets, 3),
      coverage: rate(targets, roots, 0),
      coverage3: rate(targets, roots, 3),
    };
  });
  return {
    top10: metrics[0],
    top25: metrics[1],
    mean10: ten.length ? ten.reduce((sum, s) => sum + s.count, 0) / ten.length : null,
    tenOrMore10: ten.filter((s) => s.count >= 10).length,
  };
}

export function benchmark(directory: string, key: string, samples: Sample[]) {
  for (const name of ['blog', 'blog2']) {
    const path = directory + '/' + name + '.json';
    if (!existsSync(path)) continue;
    const blog = JSON.parse(readFileSync(path, 'utf8'));
    if (blog.key !== key || !blog.articles.length) continue;
    const roots = blog.articles.map((a: Sample) => a.root);
    return {
      before: key === '1796725922' ? evaluate(previous, roots) : undefined,
      after: evaluate(samples, roots),
    };
  }
}
