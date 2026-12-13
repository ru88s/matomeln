import { mkdir, writeFile } from 'node:fs/promises';

// Reproducible crawl of the site's index around the thread's 2026-12-08/09 lifetime.
// Matches only article source URLs, rather than guessing from titles or dates.
const origin = 'https://vtuber-matomeruyon.blog.jp';
const defaultKey = '1796725922';
const firstPage = Number(process.argv[2] ?? 1);
if (!Number.isSafeInteger(firstPage) || firstPage < 1) throw Error('開始ページは正の整数です');
const key = process.argv[3] ?? defaultKey;
if (!/^\d+$/.test(key)) throw Error('スレッドキーは数字で指定してください');
const outputName = process.argv[4] ?? 'blog.json';
if (!/^[\w.-]+\.json$/.test(outputName)) throw Error('出力ファイル名はJSONファイル名で指定してください');
const pages = 20; // index pages 1–20: publication dates Dec 13 through Dec 8
const parallel = 3;
const fetchText = async (url: string) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw new Error('unreachable');
};
async function mapLimit<T, U>(items: T[], fn: (item: T) => Promise<U>): Promise<U[]> {
  let next = 0;
  const result = new Array<U>(items.length);
  await Promise.all(
    Array.from({ length: Math.min(parallel, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        result[index] = await fn(items[index]);
      }
    }),
  );
  return result;
}
const decode = (s: string) =>
  s
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, n: string) => {
      const cp = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(
      /&(?:amp|lt|gt|quot|apos|nbsp);/g,
      (x) =>
        ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' })[x] || x,
    );
const plain = (s: string) =>
  decode(
    s
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?\s*>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

async function main() {
  const indexes = await mapLimit(
    Array.from({ length: pages }, (_, i) => i + firstPage),
    async (page) => {
      const html = await fetchText(`${origin}/?p=${page}`);
      const matches = [
        ...html.matchAll(
          /<h1 class="article-title"[^>]*>\s*<a href="(https:\/\/vtuber-matomeruyon\.blog\.jp\/archives\/\d+\.html)"[^>]*>([\s\S]*?)<\/a>/g,
        ),
      ];
      if (!matches.length) throw new Error(`No article links on index page ${page}`);
      const dates = [...html.matchAll(/date : '(\d{4}-\d\d-\d\d [\d:]+)'/g)].map((m) => m[1]);
      return { page, dates, links: matches.map((m) => ({ url: m[1], title: plain(m[2]) })) };
    },
  );
  const unique = [...new Map(indexes.flatMap((x) => x.links).map((x) => [x.url, x])).values()];
  let failed = 0;
  const results = await mapLimit(unique, async (article) => {
    let html: string;
    try {
      html = await fetchText(article.url);
    } catch (error) {
      failed++;
      console.error(`FAILED ${article.url}: ${String(error)}`);
      return null;
    }
    // The generator's board URL is in an HTML comment inside the article body.
    if (!new RegExp(`bbs\\.jpnkn\\.com/test/read\\.cgi/vyoutuber2/${key}(?:/|\\b)`).test(html)) return null;
    const start = html.indexOf('<div class="article-body-inner">');
    if (start < 0) throw Error('記事本文がありません ' + article.url);
    const end = html.indexOf('<!-- /記事本文 -->', start);
    const section = html.slice(start, end > start ? end : undefined);
    const comments = [
      ...section.matchAll(
        /<dt>\s*(?:<br\s*\/?\s*>\s*)*(\d{1,4})(?:\s|&nbsp;)[\s\S]*?<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi,
      ),
    ]
      .map((m) => ({ id: Number(m[1]), body: plain(m[2]) }))
      .filter((x) => x.id > 0 && x.id <= 1000);
    if (!comments.length) {
      console.error(`NO COMMENTS ${article.url}`);
      return null;
    }
    return {
      ...article,
      root: comments[0].id,
      ids: comments.map((c) => c.id),
      count: comments.length,
      chars: comments.reduce((sum, c) => sum + [...c.body].length, 0),
      excerpt: [...comments[0].body].slice(0, 100).join(''),
      topic: article.title,
    };
  });
  const articles = results.filter((x): x is NonNullable<typeof x> => x !== null);
  await mkdir('output/topic-extract-trial', { recursive: true });
  await writeFile(`output/topic-extract-trial/${outputName}`, JSON.stringify({ key, articles }, null, 2) + '\n');
  console.log(
    JSON.stringify(
      {
        indexPages: indexes.length,
        first: indexes[0].dates[0],
        last: indexes.at(-1)?.dates.at(-1),
        uniqueArticles: unique.length,
        failed,
        matched: articles.length,
      },
      null,
      2,
    ),
  );
  if (failed) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
