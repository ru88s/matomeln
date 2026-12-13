import { mkdir, writeFile } from 'node:fs/promises';

// Matches only article source URLs, rather than guessing from titles or dates.
const origin = 'https://vtuber-matomeruyon.blog.jp';
const defaultKey = '1796725922';
const pages = 20;

const fetchText = async (url: string) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      if (attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
  throw new Error('unreachable');
};
export function fetchBlogIndex(page: number) {
  if (!Number.isSafeInteger(page) || page < 1) throw Error('ページ番号が不正です');
  return fetchText(`${origin}/?p=${page}`);
}
async function sequential<T, U>(items: T[], fn: (item: T) => Promise<U>): Promise<U[]> {
  const result: U[] = [];
  for (const item of items) result.push(await fn(item));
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

function indexMatches(html: string) {
  const matches = [
    ...html.matchAll(
      /<h1 class="article-title"[^>]*>\s*<a href="(https:\/\/vtuber-matomeruyon\.blog\.jp\/archives\/\d+\.html)"[^>]*>([\s\S]*?)<\/a>/g,
    ),
  ];
  if (!matches.length) throw new Error('記事一覧がありません');
  return matches;
}

export function indexRoots(html: string) {
  const matches = indexMatches(html);
  return matches.flatMap((m, i) => {
    const section = html.slice(m.index, matches[i + 1]?.index);
    const first = section.match(/<dt>\s*(?:<br\s*\/?\s*>\s*)*(\d{1,4})(?:\s|&nbsp;)([\s\S]*?)<\/dt>/i);
    if (!first) return [];
    const stamp = plain(first[2]).match(/\d{4}\/\d{2}\/\d{2}\(.\) \d{2}:\d{2}:\d{2}\.\d+ ID:[^\s<]+/)?.[0];
    return stamp ? [{ url: m[1], title: plain(m[2]), root: Number(first[1]), stamp }] : [];
  });
}

export async function collectBlogs(targets: { key: string; outputName: string }[], firstPage = 1) {
  if (!Number.isSafeInteger(firstPage) || firstPage < 1) throw Error('開始ページは正の整数です');
  for (const { key, outputName } of targets) {
    if (!/^\d+$/.test(key)) throw Error('スレッドキーは数字で指定してください');
    if (!/^[\w.-]+\.json$/.test(outputName)) throw Error('出力ファイル名はJSONファイル名で指定してください');
  }
  const keys = new Set(targets.map((t) => t.key));
  const indexes = await sequential(
    Array.from({ length: pages }, (_, i) => i + firstPage),
    async (page) => {
      const html = await fetchBlogIndex(page);
      const matches = indexMatches(html);
      const dates = [...html.matchAll(/date : '(\d{4}-\d\d-\d\d [\d:]+)'/g)].map((m) => m[1]);
      return { page, dates, links: matches.map((m) => ({ url: m[1], title: plain(m[2]) })) };
    },
  );
  const unique = [...new Map(indexes.flatMap((x) => x.links).map((x) => [x.url, x])).values()];
  let failed = 0;
  const results = await sequential(unique, async (article) => {
    let html: string;
    try {
      html = await fetchText(article.url);
    } catch (error) {
      failed++;
      console.error(`FAILED ${article.url}: ${String(error)}`);
      return null;
    }
    const start = html.indexOf('<div class="article-body-inner">');
    if (start < 0) {
      if ([...keys].some((key) => html.includes(`/test/read.cgi/vyoutuber2/${key}/`)))
        throw Error('記事本文がありません ' + article.url);
      return null;
    }
    const end = html.indexOf('<!-- /記事本文 -->', start);
    const section = html.slice(start, end > start ? end : undefined);
    // The first source identifies the root. Later sections can quote other threads.
    const key = section.match(
      /掲示板URL\s*:\s*https?:\/\/bbs\.jpnkn\.com\/test\/read\.cgi\/vyoutuber2\/(\d+)\b/,
    )?.[1];
    if (!key || !keys.has(key)) return null;
    const comments = [
      ...section.matchAll(
        /<dt>\s*(?:<br\s*\/?\s*>\s*)*(\d{1,4})(?:\s|&nbsp;)[\s\S]*?<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi,
      ),
    ]
      .map((m) => ({ id: Number(m[1]), body: plain(m[2]) }))
      .filter((x) => x.id > 0 && x.id <= 1000);
    if (!comments.length) throw Error('先頭レスを取得できません ' + article.url);
    return {
      key,
      ...article,
      root: comments[0].id,
      ids: comments.map((c) => c.id),
      count: comments.length,
      chars: comments.reduce((sum, c) => sum + [...c.body].length, 0),
      excerpt: [...comments[0].body].slice(0, 100).join(''),
      topic: article.title,
    };
  });
  if (failed) throw Error(`記事の取得に${failed}件失敗しました。部分的な集計は保存しません。`);
  await mkdir('output/topic-extract-trial', { recursive: true });
  for (const { key, outputName } of targets) {
    const articles = results.flatMap((item) => {
      if (!item || item.key !== key) return [];
      const { key: _, ...article } = item;
      return [article];
    });
    if (!articles.length) throw Error(`${key} の記事なし。対象期間に合わせて開始ページを指定してください`);
    await writeFile(
      `output/topic-extract-trial/${outputName}`,
      JSON.stringify({ key, articles }, null, 2) + '\n',
    );
    console.log({
      key,
      first: indexes[0].dates[0],
      last: indexes.at(-1)?.dates.at(-1),
      uniqueArticles: unique.length,
      matched: articles.length,
    });
  }
}

if (require.main === module)
  collectBlogs(
    [{ key: process.argv[3] ?? defaultKey, outputName: process.argv[4] ?? 'blog.json' }],
    Number(process.argv[2] ?? 1),
  ).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
