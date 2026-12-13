import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fetchSubject } from '../lib/jpnkn-api';
import { collectBlogs } from './topic-extract-blog';

export const training = ['10643', '10644', '10645', '10646', '10647'];
export const holdout = ['10641', '10642', '10640', '10638'];

type Thread = { number: string; key: string };

// Recorded from vyoutuber2/subject.txt on 2026-12-13. The DAT remains available
// by key even after these entries roll off the board's subject list.
const archive = new Map([
  ['10640', '1796400510'],
  ['10638', '1796269048'],
  ['10641', '1796469856'],
  ['10642', '1796549462'],
  ['10643', '1796617413'],
  ['10644', '1796725922'],
  ['10645', '1796816976'],
  ['10646', '1796943251'],
  ['10647', '1796992737'],
  ['10648', '1797067732'],
]);

function threadNumber(name: string) {
  const match = name
    .normalize('NFKC')
    .trim()
    .match(/^(?:なんJVYoutuber部\s*)?(\d+)$/i);
  if (!match) throw Error(`スレ名または番号を指定してください（${name}）`);
  return match[1];
}

export async function resolveThreads(names: string[]): Promise<Thread[]> {
  const numbers = [...new Set(names.map(threadNumber))];
  const keys = new Map(archive);
  if (numbers.some((n) => !keys.has(n))) {
    for (const { key, title } of await fetchSubject('vyoutuber2')) {
      const match = title
        .normalize('NFKC')
        .trim()
        .match(/^なんJVYoutuber部\s*(\d+)$/i);
      if (match && !keys.has(match[1])) keys.set(match[1], key);
    }
  }
  return numbers.map((number) => {
    const key = keys.get(number);
    if (!key) throw Error(`subject.txt と保存済みキーにスレ ${number} がありません`);
    return { number, key };
  });
}

export function blogPath(number: string): string {
  if (holdout.includes(number)) return `fixtures/topic-extract/blog_${number}.json`;
  const name = number === '10644' ? 'blog' : number === '10645' ? 'blog2' : `blog_${number}`;
  return `output/topic-extract-trial/${name}.json`;
}

export async function ensureBlogs(threads: Thread[]): Promise<void> {
  const missing = [];
  for (const { number, key } of threads) {
    const path = blogPath(number);
    try {
      const data = JSON.parse(await readFile(path, 'utf8'));
      if (String(data.key) !== key || !Array.isArray(data.articles) || !data.articles.length)
        throw Error(`${path} のキーまたは記事一覧が不正です`);
    } catch (error) {
      if (holdout.includes(number) || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      missing.push({ key, outputName: basename(path) });
    }
  }
  if (missing.length) await collectBlogs(missing);
}
