const origin = 'https://bbs.jpnkn.com';

async function read(path: string) {
  const res = await fetch(origin + path, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw Error(path + ' HTTP ' + res.status);
  return new TextDecoder('shift_jis').decode(await res.arrayBuffer());
}

function plain(value: string) {
  return value
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) => {
      const n = Number(code.replace(/^x/i, '0x'));
      return n <= 0x10ffff ? String.fromCodePoint(n) : '�';
    })
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&quot;', '"')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&');
}

export function parseSubject(text: string) {
  return text.split(/\r?\n/).flatMap((line) => {
    const m = line.match(/^(\d+)\.dat<>(.*?)\s*\((\d+)\)$/);
    return m ? [{ key: m[1], title: plain(m[2]), count: Number(m[3]) }] : [];
  });
}

export function parseDat(text: string) {
  const lines = text.split(/\r?\n/);
  const title = plain(lines[0].split('<>')[4] ?? '');
  const posts = lines.flatMap((line, index) => {
    const body = line.split('<>')[3];
    return body ? [{ id: index + 1, body: plain(body) }] : [];
  });
  if (!title || !posts.length) throw Error('jpnkn DATの形式が不正です');
  return { title, posts };
}

export async function fetchSubject(board: string) {
  if (!/^\w+$/.test(board)) throw Error('不正な板名');
  return parseSubject(await read('/' + board + '/subject.txt'));
}

export async function fetchJpnkn(board: string, key?: string) {
  if (!key) key = (await fetchSubject(board))[0]?.key;
  if (!/^\w+$/.test(board) || !key || !/^\d+$/.test(key)) throw Error('板名・キーを確認してください');
  return {
    key,
    url: `${origin}/test/read.cgi/${board}/${key}/`,
    ...parseDat(await read(`/${board}/dat/${key}.dat`)),
  };
}
