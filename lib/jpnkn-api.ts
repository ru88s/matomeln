const origin = 'https://bbs.jpnkn.com';

async function read(path: string, deadline?: AbortSignal) {
  const timeout = AbortSignal.timeout(20000);
  const res = await fetch(origin + path, { signal: deadline ? AbortSignal.any([timeout, deadline]) : timeout });
  if (!res.ok) throw Error(path + ' HTTP ' + res.status);
  return new TextDecoder('shift_jis').decode(await res.arrayBuffer());
}

// jpnkn DAT is Windows-31J/CP932, but a few emoji variation selectors are
// emitted as the unmappable byte pair FC FC.  TextDecoder turns that pair into
// U+FFFD.  Restore it only in an emoji/keycap context so unrelated malformed
// CP932 bytes remain visible as the replacement character.
function restoreCp932EmojiVariation(value: string) {
  return value
    .replace(/([0-9#*])\uFFFD+(?=\u20E3)/g, '$1\uFE0F')
    .replace(/(\p{Extended_Pictographic})\uFFFD+/gu, '$1\uFE0F');
}

function plain(value: string) {
  return restoreCp932EmojiVariation(
    value
      .replace(/<br\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) => {
        const n = Number(code.replace(/^x/i, '0x'));
        return Number.isSafeInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
          ? String.fromCodePoint(n)
          : _;
      })
      .replaceAll('&gt;', '>')
      .replaceAll('&lt;', '<')
      .replaceAll('&quot;', '"')
      .replaceAll('&nbsp;', ' ')
      .replaceAll('&amp;', '&'),
  );
}

export function parseSubject(text: string) {
  return text.split(/\r?\n/).flatMap((line) => {
    const m = line.match(/^(\d+)\.dat<>(.*?)\s*\((\d+)\)$/);
    return m ? [{ key: m[1], title: plain(m[2]), count: Number(m[3]) }] : [];
  });
}

function parseDatTime(value: string): number | undefined {
  const m = value.match(
    /^\s*(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\([^)]*\))?\s+(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(?:\s|$)/,
  );
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  const milliseconds = m[7] ? Number(m[7].padEnd(3, '0')) : 0;

  // DAT timestamps are Japanese local time. Build/validate in UTC first so
  // the result is independent of the machine timezone, then subtract JST.
  const local = new Date(0);
  local.setUTCFullYear(year, month - 1, day);
  local.setUTCHours(hour, minute, second, milliseconds);
  if (
    !Number.isFinite(local.getTime()) ||
    local.getUTCFullYear() !== year ||
    local.getUTCMonth() !== month - 1 ||
    local.getUTCDate() !== day ||
    local.getUTCHours() !== hour ||
    local.getUTCMinutes() !== minute ||
    local.getUTCSeconds() !== second ||
    local.getUTCMilliseconds() !== milliseconds
  ) {
    return undefined;
  }
  return local.getTime() - 9 * 60 * 60 * 1000;
}

export function parseDat(text: string) {
  const lines = text.split(/\r?\n/);
  const title = plain(lines[0].split('<>')[4] ?? '');
  const posts = lines.flatMap((line, index) => {
    const fields = line.split('<>');
    const body = fields[3];
    if (!body) return [];
    const time = parseDatTime(fields[2] ?? '');
    return [
      {
        id: index + 1,
        body: plain(body),
        ...(time === undefined ? {} : { time }),
      },
    ];
  });
  if (!title || !posts.length) throw Error('jpnkn DATの形式が不正です');
  return { title, posts };
}

export async function fetchSubject(board: string) {
  if (!/^\w+$/.test(board)) throw Error('不正な板名');
  return parseSubject(await read('/' + board + '/subject.txt'));
}

export async function fetchJpnkn(board: string, key?: string, deadline?: AbortSignal) {
  if (!key) key = (await fetchSubject(board))[0]?.key;
  if (!/^\w+$/.test(board) || !key || !/^\d+$/.test(key)) throw Error('板名・キーを確認してください');
  return {
    key,
    url: `${origin}/test/read.cgi/${board}/${key}/`,
    ...parseDat(await read(`/${board}/dat/${key}.dat`, deadline)),
  };
}
