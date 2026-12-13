import { readFile, readdir } from 'node:fs/promises';
import { parseDat } from '../lib/jpnkn-api';
import { prepareTopics } from '../lib/topic-extract';
import { holdout, training } from './topic-extract-sources';

const fixtures = 'fixtures/topic-extract';
export function prepareThread(
  number: string,
  posts: Parameters<typeof prepareTopics>[0],
  roots: Set<number>,
) {
  const data = prepareTopics(posts, true);
  const last = Math.max(...roots);
  const samples = data.rows.filter((c) => c.root <= last);
  return { number, roots, data, samples };
}
export type Thread = ReturnType<typeof prepareThread>;

export function eligible(number: string) {
  return (
    /^106\d{2}$/.test(number) &&
    !holdout.includes(number) &&
    (Number(number) <= 10637 || number === '10639' || training.includes(number))
  );
}

export function newestThreads(numbers: string[], n: number) {
  const ids = [...new Set(numbers.filter(eligible))].sort((a, b) => Number(b) - Number(a));
  if (!Number.isInteger(n) || n < 1 || n > ids.length)
    throw Error(`--train-n は1〜${ids.length}の整数を指定してください`);
  return ids.slice(0, n);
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

export async function loadDataset() {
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
  return { evaluation, pool };
}
