import { group, topicNames } from './topic-title';
export type Post = { id: number; body: string; time?: number };
export const threshold = 6;

// ai-summarize の半角・全角対応を範囲指定にも適用。同一レスからの票は1つ。
export function anchors(body: string, max: number) {
  const ids = new Set<number>();
  for (const [, start, end] of body.normalize('NFKC').matchAll(/>>(\d+)(?:\s*[-–〜~]\s*(\d+))?/g)) {
    const last = Math.min(max, Number(end ?? start));
    for (let id = Math.max(1, Number(start)); id <= last; id++) ids.add(id);
  }
  return [...ids];
}

function noise({ id, body }: Post) {
  return (
    id === 1 ||
    !/\S/.test(body) ||
    /次スレ|スレ立て|荒らし|!extend|埋め立て|(.{1,16})\1{9,}/u.test(body) ||
    (id <= 10 && /テンプレ|前スレ|避難所|保守/.test(body)) ||
    (body.split('\n').length >= 4 && (body.match(/[ 　│┃┌┐└┘─＿￣／＼|]/g)?.length ?? 0) > body.length * 0.25)
  );
}

export const weights = {
  direct: 4,
  namedSource: 1.5,
  replyPenalty: 1.5,
  link: 2,
  media: 2,
  descendants: 0.4,
  depth: 0.6,
  density: 0.65,
  laughter: 1,
};

const laughter = /草|笑|[wｗ]{2,}|ワロ|🤣|😂/i;
const linkPattern = /https?:\/\/[^\s<>"「」]+/gi;
function grams(body: string) {
  const text = body
    .normalize('NFKC')
    .toLowerCase()
    .replace(linkPattern, '')
    .replace(/>>\d+|@\w+|\d{4}\/\d+\/\d+|公式|配信|ライバー|チャンネル|vtuber|youtube/g, '');
  const result = new Set<string>();
  for (const [part] of text.matchAll(/[\p{L}\dー]+/gu)) {
    for (let n = 2; n <= 4; n++)
      for (let i = 0; i + n <= part.length; i++) {
        const word = part.slice(i, i + n);
        if (n === 2 && !/^[一-龠々]{2}$/.test(word)) continue;
        if (/^(今日|明日|昨日|普通|自分|今回|時間|以上|以下|大手|本当|運営|動画|話題)$/.test(word)) continue;
        if (!/^[ぁ-んー\d]+$/.test(word) || n === 4) result.add(word);
      }
  }
  return result;
}

function similar(a: Set<string>, b: Set<string>) {
  let hits = 0;
  for (const word of a) if (b.has(word)) hits++;
  return hits > 0 && (2 * hits) / (a.size + b.size) >= 0.7;
}

export function similarTitles(a: string, b: string) {
  const clean = (title: string) => title.replace(/^【[^】]+】/, '');
  return clean(a) === clean(b) || similar(grams(clean(a)), grams(clean(b)));
}

function urls(body: string) {
  return (body.match(linkPattern) ?? []).map((raw) => {
    try {
      const url = new URL(raw);
      if (url.hostname === 'twitter.com') url.hostname = 'x.com';
      const video =
        url.hostname === 'youtu.be'
          ? url.pathname.slice(1)
          : /^(www\.)?youtube\.com$/.test(url.hostname)
            ? url.searchParams.get('v')
            : null;
      if (video) return 'video:' + video;
      url.hash = '';
      for (const key of [...url.searchParams.keys()])
        if (/^(utm_.*|si|s|t)$/.test(key)) url.searchParams.delete(key);
      return url.href;
    } catch {
      return raw;
    }
  });
}

export function extractTopics(posts: Post[]) {
  const sorted = posts.filter((p) => !noise(p)).sort((a, b) => a.id - b.id);
  const replies = new Map<number, Post[]>();
  const terms = new Map<number, Set<string>>();
  const anchored = new Set<number>();
  for (const p of sorted) {
    terms.set(p.id, new Set([...grams(p.body), ...topicNames(p.body)]));
    if (/>>\s*\d/.test(p.body.normalize('NFKC'))) anchored.add(p.id);
    for (const id of anchors(p.body, p.id - 1)) {
      const children = replies.get(id) ?? [];
      children.push(p);
      replies.set(id, children);
    }
  }
  const chains = sorted.map((p, index) => {
    const direct = replies.get(p.id)?.length ?? 0;
    const link = /https?:\/\//i.test(p.body);
    const media =
      /https?:\/\/(?:[^/\s]+\.)?(?:youtube\.com|youtu\.be|x\.com|twitter\.com|news\.|imgur\.com)|https?:\/\/\S+(?:\.(?:png|jpe?g|webp|gif)|\/news\/)/i.test(
        p.body,
      );
    const base = direct * weights.direct + Number(link) * weights.link + Number(media) * weights.media;
    const chain = new Set([p.id]);
    let level = [p],
      depth = 0;
    while (level.length && depth < 3) {
      level = level
        .flatMap((parent) => replies.get(parent.id) ?? [])
        .filter((child) => {
          if (chain.has(child.id)) return false;
          chain.add(child.id);
          return true;
        });
      if (level.length) depth++;
    }
    return { p, index, chain, base, direct, depth };
  });
  // Freeze boundaries before adding reactions so scoring does not depend on iteration order.
  const boundaries = new Set(
    chains.filter((c) => c.base >= threshold && !anchored.has(c.p.id)).map((c) => c.p.id),
  );
  const ranked = chains
    .map(({ p, index, chain, base, direct, depth }) => {
      const selected = new Set([...chain].slice(0, 40));
      const context = new Set(terms.get(p.id));
      let nearby = 0,
        density = 0,
        laughs = 0,
        reactions = 0,
        last = p,
        inside = true;
      for (const q of sorted.slice(index + 1, index + 31)) {
        if (q.id > p.id + 30) break;
        if (boundaries.has(q.id)) inside = false;
        const reply = chain.has(q.id);
        if (!reply) {
          if (!inside || anchored.has(q.id) || /https?:\/\//i.test(q.body)) continue;
          const quick =
            q.id - last.id <= 3 &&
            q.body.length <= 32 &&
            (laughter.test(q.body) ||
              /^(それな|わかる|うお|おお|えっ|マジ|やば|きた|来た|かわい|すご|つよ|ほんま|せや|ファッ)|[！？!]{2,}/i.test(
                q.body,
              ));
          const shared = [...terms.get(q.id)!].some((w) => context.has(w));
          if (!quick && !shared) continue;
          if (q.id <= p.id + 25 && nearby < 10 && selected.size < 40) {
            selected.add(q.id);
            nearby++;
          }
        } else for (const word of terms.get(q.id)!) context.add(word);
        const gap = q.time != null && last.time != null ? Math.max(0, q.time - last.time) : 0;
        density += 1 / Math.sqrt(q.id - last.id) / (1 + gap / 120000);
        reactions++;
        if (laughter.test(q.body)) laughs++;
        last = q;
      }
      const laughterRate = laughs / Math.max(1, reactions);
      const score =
        base +
        (base >= weights.link && /https?:/.test(p.body) && (group([p]) || topicNames(p.body).length)
          ? weights.namedSource
          : 0) -
        (anchored.has(p.id) ? weights.replyPenalty : 0) +
        weights.descendants * (chain.size - 1 - direct) +
        weights.depth * Math.max(0, depth - 1) +
        weights.density * density +
        weights.laughter * laughterRate;
      return { root: p.id, score, direct, depth, density, laughterRate, nearby, selected, body: p.body };
    })
    .filter((c) => c.score >= threshold && c.selected.size >= 2)
    .sort((a, b) => b.score - a.score || a.root - b.root);
  const seen: { ids: Set<number>; links: string[]; names: string[]; title: string }[] = [];
  const candidates = [];
  for (const { selected, body, ...info } of ranked) {
    const links = urls(body);
    const names = [...new Set(topicNames(body))];
    const title =
      body
        .replace(linkPattern, '')
        .replace(/>>\d+/g, '')
        .split('\n')
        .find((s) => s.length >= 8)
        ?.slice(0, 60) ?? '';
    if (
      seen.some(
        (prev) =>
          links.some((l) => prev.links.includes(l)) ||
          names.filter((n) => prev.names.includes(n)).length >= 2 ||
          (title && prev.title && similarTitles(title, prev.title)) ||
          [...selected].filter((id) => prev.ids.has(id)).length >=
            0.3 * Math.min(selected.size, prev.ids.size),
      )
    )
      continue;
    seen.push({ ids: selected, links, names, title });
    candidates.push({ ...info, posts: sorted.filter((p) => selected.has(p.id)) });
  }
  return { threshold, aboveThreshold: ranked.length, candidates };
}
