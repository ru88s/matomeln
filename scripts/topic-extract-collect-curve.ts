import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fetchBlogIndex, indexRoots } from './topic-extract-blog';
import { blogPath, resolveThreads, training } from './topic-extract-sources';

const dir = 'fixtures/topic-extract/curve';
const cache = 'output/topic-extract-trial/index';
const decode = (bytes: Buffer) => new TextDecoder('shift_jis').decode(bytes);

async function cached(path: string, load: () => Promise<Buffer>) {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const bytes = await load();
  await writeFile(path, bytes);
  return bytes;
}

async function dat(number: string, key: string) {
  const validate = (bytes: Buffer) => {
    const lines = decode(bytes).split(/\r?\n/);
    if (
      lines[0].split('<>')[4]?.normalize('NFKC').trim() !== 'なんJVYoutuber部' + number ||
      lines.length < 1000
    )
      throw Error('DATを確認してください ' + number);
    return lines;
  };
  const bytes = await cached(`${dir}/${number}.dat`, async () => {
    await sleep(1100);
    const res = await fetch(`https://bbs.jpnkn.com/vyoutuber2/dat/${key}.dat`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw Error('DAT HTTP ' + res.status);
    const raw = Buffer.from(await res.arrayBuffer());
    validate(raw);
    return raw;
  });
  return validate(bytes);
}

async function main(first: number, last: number) {
  if (![first, last].every((n) => Number.isSafeInteger(n) && n > 0) || last < first)
    throw Error('開始・終了ページを指定してください');
  await mkdir(dir, { recursive: true });
  await mkdir(cache, { recursive: true });
  for (const { number, key } of await resolveThreads(training)) {
    await dat(number, key);
    await cached(`${dir}/blog_${number}.json`, () => readFile(blogPath(number)));
  }
  // Only read the previous-thread URL from the first post of 10638.
  let previous = decode(await readFile('fixtures/topic-extract/10638.dat')).split('\n')[0];
  const byPost = new Map<string, number | null>();
  type Article = Omit<ReturnType<typeof indexRoots>[number], 'stamp'>;
  const groups = new Map<number, { key: string; articles: Article[] }>();
  for (let n = 10637; n >= 10600; n--) {
    const key = [...previous.matchAll(/read\.cgi\/vyoutuber2\/(\d+)/g)].at(-1)?.[1];
    if (!key) throw Error('前スレ不明 ' + n);
    const lines = await dat(String(n), key);
    previous = lines[0];
    groups.set(n, { key, articles: [] });
    lines.slice(0, 1000).forEach((line, i) => {
      const id = i + 1 + ' ' + line.split('<>')[2];
      byPost.set(id, byPost.has(id) ? null : n);
    });
  }
  const seen = new Set<string>();
  for (let p = first; p <= last; p++) {
    const html = await cached(`${cache}/${p}.html`, async () => {
      const page = await fetchBlogIndex(p);
      indexRoots(page);
      return Buffer.from(page);
    });
    for (const { stamp, ...article } of indexRoots(html.toString())) {
      const number = byPost.get(article.root + ' ' + stamp);
      if (!number || seen.has(article.url)) continue;
      seen.add(article.url);
      groups.get(number)!.articles.push(article);
    }
  }
  for (const [number, group] of groups) {
    console.log(number, group.articles.length);
    if (group.articles.length >= 10)
      await writeFile(`${dir}/blog_${number}.json`, JSON.stringify(group, null, 2) + '\n');
  }
}
main(Number(process.argv[2]), Number(process.argv[3])).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
