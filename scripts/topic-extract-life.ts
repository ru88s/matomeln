import { fetch5chThread, parse5chUrl, parseDatFile } from '../lib/5ch-api';

export async function fetchLife(url: string) {
  const info = parse5chUrl(url);
  if (!info) throw Error('5ch URLを確認してください');
  const { server, board, threadKey: key } = info;
  const thread = await fetch5chThread(url).catch(async () => {
    // Node ではブラウザ用フォールバックの相対 URL を解決できない。
    console.warn('既存経路に接続できないため5ch.ioのDATを取得します');
    const res = await fetch(`https://${server}.5ch.io/${board}/dat/${key}.dat`, {
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw Error('5ch DAT HTTP ' + res.status);
    return parseDatFile(new TextDecoder('shift_jis').decode(await res.arrayBuffer()), info);
  });
  if (!thread?.comments.length) throw Error('5chのレスが取得できませんでした');
  return {
    title: thread.talk.title,
    key,
    url,
    posts: thread.comments.map((c) => ({ id: Number(c.res_id), body: c.body })),
  };
}
