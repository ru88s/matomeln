import model from './topic-model-30.json';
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
  breadth: 2.4,
  quote: 4,
  official: 2,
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

// A quoted announcement and a later personal post often have unrelated URLs.
export function sameStory(a: Post[], b: Post[]) {
  if (Math.abs(a[0].id - b[0].id) > 100) return false;
  const names = topicNames(a[0].body.replace(/\s/g, ''));
  if (!topicNames(b[0].body.replace(/\s/g, '')).some((n) => names.includes(n))) return false;
  const keywords = (posts: Post[]) =>
    new Set(
      posts
        .flatMap(
          (p) =>
            p.body
              .normalize('NFKC')
              .replace(linkPattern, '')
              .replace(/@\w+|#\S+|>>\d+|\d{4}\/\d+\/\d+/g, '')
              .match(/\d+(?:万|億|兆|垓|倍|連|枚|点)|[ァ-ヴー]{3,}|[一-龠]{2,}/g) ?? [],
        )
        .filter(
          (w) =>
            !names.some((n) => n.includes(w)) &&
            !/^(グッズ|カードショップ|チャンネル|イベント|ライブ|ゲーム|コラボ)$/.test(w) &&
            !/^(公式|配信|今日|明日|動画|ライバー|自分|時間|本人|告知|公開|開始|予定)$/.test(w),
        ),
    );
  const left = keywords(a);
  return [...keywords(b)].some((w) => left.has(w));
}

export function prepareTopics(posts: Post[], vtuber = false) {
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
  const frequency = new Map<string, number>();
  for (const words of terms.values()) for (const w of words) frequency.set(w, (frequency.get(w) ?? 0) + 1);
  const distinctive = (w: string) =>
    (frequency.get(w) ?? 0) <= 18 &&
    /[一-龠ァ-ヴ]/.test(w) &&
    !/^(にじ|さんじ|ホロ|公式|ゲーム|コラボ|ライブ配信|配信|イベント|チャンネル|ライバー|難しい|昨日|明日|本日|最新|最近|大手|グッズ|カード$)/.test(
      w,
    );
  const chains = sorted.map((p, index) => {
    const direct = replies.get(p.id)?.length ?? 0;
    const link = /https?:\/\//i.test(p.body);
    const media =
      /https?:\/\/(?:[^/\s]+\.)?(?:youtube\.com|youtu\.be|x\.com|twitter\.com|news\.|imgur\.com)|https?:\/\/\S+(?:\.(?:png|jpe?g|webp|gif)|\/news\/)/i.test(
        p.body,
      );
    const official = link && /公式|official|@\w+_info\b/i.test(p.body);
    const base = direct * weights.direct + Number(link) * weights.link + Number(media) * weights.media;
    const chain = new Set([p.id]);
    let level = [p],
      depth = 0;
    while (level.length && depth < 6) {
      level = level
        .flatMap((parent) => replies.get(parent.id) ?? [])
        .filter((child) => {
          if (chain.has(child.id)) return false;
          chain.add(child.id);
          return true;
        });
      if (level.length) depth++;
    }
    return { p, index, chain, base, direct, depth, official };
  });
  // Freeze boundaries before adding reactions so scoring does not depend on iteration order.
  const boundaries = new Set(
    chains.filter((c) => c.base >= threshold && !anchored.has(c.p.id)).map((c) => c.p.id),
  );
  const rows = chains.map(({ p, index, chain, base, direct, depth, official }) => {
    const quoted = /@\w+\s*[(（]\d{4}\//.test(p.body) && /https?:/.test(p.body);
    const quoteThread = vtuber && quoted;
    let bridge: Set<string> | undefined;
    let shortRun = 0;
    const selected = new Set([...chain].slice(0, 14));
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
        const adjacent =
          q.id === last.id + 1 && (q.time == null || last.time == null || q.time - last.time <= 90000);
        const quick = quoteThread
          ? adjacent &&
            shortRun < 2 &&
            /^(?:草+|[wｗ]+|笑+|え[えぇっ]+|それな|わかる|うお+|おお+|マジか?|やばい?|きた|来た|かわいい|すごい|つよい?|ほんま|せや|ファッ)[…！？!?。ー]*$/i.test(
              q.body.trim(),
            )
          : q.id - last.id <= 3 &&
            q.body.length <= 32 &&
            (laughter.test(q.body) ||
              /^(それな|わかる|うお|おお|えっ|マジ|やば|きた|来た|かわい|すご|つよ|ほんま|せや|ファッ)|[！？!]{2,}/i.test(
                q.body,
              ));
        const shared = [...terms.get(q.id)!].some((w) => context.has(w) && distinctive(w));
        // Allow one consecutive follow-up on a new phrase introduced by a root-related reply.
        const continuation =
          quoteThread &&
          adjacent &&
          bridge &&
          [...terms.get(q.id)!].some(
            (w) => w.length >= 3 && distinctive(w) && bridge?.has(w) && /^[一-龠ァ-ヴー]+$/.test(w),
          );
        if (!quick && !shared && !continuation) continue;
        if (quoteThread) {
          bridge = shared ? terms.get(q.id) : undefined;
          shortRun = shared || continuation ? 0 : shortRun + 1;
        }
        if (q.id <= p.id + 25 && nearby < 10 && selected.size < 14) {
          selected.add(q.id);
          nearby++;
        }
      } else {
        bridge = undefined;
        shortRun = 0;
        for (const word of terms.get(q.id)!) context.add(word);
      }
      const gap = q.time != null && last.time != null ? Math.max(0, q.time - last.time) : 0;
      density += 1 / Math.sqrt(q.id - last.id) / (1 + gap / 120000);
      reactions++;
      if (laughter.test(q.body)) laughs++;
      last = q;
    }
    // Beyond a boundary, require a distinctive phrase from the root or its replies.
    const vocabulary = new Set<string>();
    for (const id of selected)
      if (chain.has(id))
        for (const w of terms.get(id)!) {
          if (!distinctive(w)) continue;
          if ((frequency.get(w) ?? 0) <= 14) vocabulary.add(w);
        }
    const related =
      base < threshold && !(vtuber && official)
        ? []
        : sorted
            .slice(Math.max(0, index - (vtuber ? 15 : 8)), index + 101)
            .flatMap((q) => {
              if (
                selected.has(q.id) ||
                boundaries.has(q.id) ||
                anchored.has(q.id) ||
                Math.abs(q.id - p.id) > 100
              )
                return [];
              const distance = Math.abs(q.id - p.id);
              const hits = [...terms.get(q.id)!].filter((w) => vocabulary.has(w));
              if (!hits.length || (distance > 20 && !hits.some((w) => w.length >= 3))) return [];
              if (/https?:/.test(q.body) && !hits.some((w) => w.length >= 4 && /^[ァ-ヴー一-龠]+$/.test(w)))
                return [];
              if (
                distance > 60 &&
                !hits.some(
                  (w) => w.length >= 4 && /^[一-龠ァ-ヴー]+$/.test(w) && (frequency.get(w) ?? 0) <= 8,
                )
              )
                return [];
              if (
                distance > 20 &&
                hits.length < 3 &&
                !hits.some((w) => w.length >= 4 && /^[ァ-ヴー一-龠]+$/.test(w))
              )
                return [];
              return [{ q, strength: Math.min(6, hits.length) / Math.sqrt(distance) }];
            })
            .sort((a, b) => b.strength - a.strength);
    let before = 0;
    for (const { q } of related) {
      if (selected.size >= (vtuber ? 14 : 12)) break;
      if (q.id < p.id && before++ >= 2) continue;
      selected.add(q.id);
      nearby++;
      for (const child of replies.get(q.id) ?? []) {
        if (selected.size >= (vtuber ? 14 : 12)) break;
        if (child.id > p.id && !selected.has(child.id)) {
          selected.add(child.id);
          nearby++;
        }
      }
    }
    // Explicit replies to a reaction are stronger evidence than another nearby aside.
    for (const id of [...selected]) {
      if (chain.has(id)) continue;
      for (const child of replies.get(id) ?? []) {
        if (selected.size >= 14) break;
        if (child.id > p.id && !selected.has(child.id)) {
          selected.add(child.id);
          nearby++;
        }
      }
    }
    // Do not propagate vocabulary from inferred reactions into a new topic.
    if (vtuber && selected.size < 10) {
      const target = 10;
      const local = sorted.slice(index + 1, index + (official || quoteThread ? 81 : 41));
      for (const q of local) {
        if (selected.size >= target) break;
        if (selected.has(q.id) || /https?:/.test(q.body)) continue;
        const parents = anchors(q.body, q.id - 1);
        const reply = parents.length && parents.every((id) => selected.has(id));
        const shared = [...terms.get(q.id)!].some(
          (w) =>
            terms.get(p.id)!.has(w) &&
            distinctive(w) &&
            (q.id - p.id <= 15 ? w.length >= 2 : w.length >= 4 && /^[一-龠ァ-ヴー]+$/.test(w)),
        );
        if (!reply && (anchored.has(q.id) || !shared || boundaries.has(q.id))) continue;
        selected.add(q.id);
        nearby++;
      }
    }
    const laughterRate = laughs / Math.max(1, reactions);
    const score =
      base +
      (quoted && direct ? weights.quote + (/公式|official/i.test(p.body) ? weights.official : 0) : 0) +
      (direct && !anchored.has(p.id) ? Math.max(0, Math.min(9, selected.size - 3)) * weights.breadth : 0) +
      (base >= weights.link && /https?:/.test(p.body) && (group([p]) || topicNames(p.body).length)
        ? weights.namedSource
        : 0) -
      (anchored.has(p.id) ? weights.replyPenalty : 0) +
      weights.descendants * (chain.size - 1 - direct) +
      weights.depth * Math.max(0, depth - 1) +
      weights.density * density +
      weights.laughter * laughterRate;
    const previous = sorted.slice(Math.max(0, index - 5), index);
    const continued = previous.some((q) =>
      [...terms.get(q.id)!].some((w) => distinctive(w) && terms.get(p.id)!.has(w)),
    );
    const text = p.body.replace(/https?:\/\/\S+/gi, '');
    const responses = replies.get(p.id) ?? [];
    const features = {
      textLength: text.replace(/\s/g, '').length,
      agency: +/にじさんじ|NIJISANJI|ホロライブ|hololive|ぶいすぽ|ななしいんく|ネオポルテ|あおぎり高校/i.test(
        text,
      ),
      event: +/企画|大会|コラボ|対決|決勝|対抗|グランプリ|参加型/.test(text),
      announcement: +/お知らせ|告知|解禁|配信開始|配信予定|お披露目|本日.{0,8}時|新衣装|重大発表/.test(text),
      goods: +/グッズ|受注|販売|発売|予約開始|再販/.test(text),
      concert: +/ライブ(?!配信)|フェス|歌枠|公演|チケット|ワンマン|周年/.test(
        text.replace(/ホロライブ/g, ''),
      ),
      freshQuote: +(quoted && !continued),
      pause:
        index && p.time && sorted[index - 1].time
          ? Math.min(300, Math.max(0, p.time - sorted[index - 1].time!) / 1000)
          : 0,
      replyLaughs: responses.filter((q) => laughter.test(q.body)).length,
      substantive: responses.filter((q) => q.body.replace(/>>\d+|https?:\/\/\S+|\s/g, '').length >= 12)
        .length,
      surprise: responses.filter((q) => /[！？!?]|えぇ|すご|かわい|やば|マジ/.test(q.body)).length,
      direct,
      descendants: chain.size - 1,
      depth,
      density,
      laughterRate,
      score,
      length: p.body.length,
      position: index / sorted.length,
      early: +(p.id <= 10),
      link: +/https?:/.test(p.body),
      image: +/imgur|pbs\.twimg|\.(png|jpe?g|webp|gif)/i.test(p.body),
      quoted: +quoted,
      official: +official,
      reply: +anchored.has(p.id),
      break: +!continued,
      caption: +(quoted && /\S/.test(p.body.split(/[^\n]*@\w+\s*[(（]\d{4}\//)[0])),
      broadcast: +/\d+:\d+開始/.test(p.body),
      named: +!!group([p]),
      hasReply: +!!direct,
      breadth: selected.size,
      quoteReply: +(quoted && !!direct),
    };
    return {
      root: p.id,
      score,
      direct,
      depth,
      density,
      laughterRate,
      nearby,
      selected,
      body: p.body,
      features,
    };
  });
  return { sorted, rows };
}

export type Features = ReturnType<typeof prepareTopics>['rows'][number]['features'];
export type Model = Partial<Record<keyof Features, number>>;
export const transform = (value: number) => Math.log1p(Math.max(0, value));
export function predict(f: Features, coefficients: Model) {
  return (Object.keys(coefficients) as (keyof Features)[]).reduce(
    (sum, k) => sum + transform(f[k]) * coefficients[k]!,
    0,
  );
}
export function rankTopics(
  { sorted, rows }: ReturnType<typeof prepareTopics>,
  coefficients?: Model,
  limit = Infinity,
) {
  const ranked = rows
    .filter(
      (c) =>
        (c.score >= threshold && c.selected.size >= 2) ||
        (coefficients &&
          (c.features.quoted || c.features.official || c.features.image || c.features.broadcast)),
    )
    .map((c) => ({
      ...c,
      selected: new Set(c.selected),
      score: coefficients ? predict(c.features, coefficients) : c.score,
    }))
    .sort((a, b) => b.score - a.score || a.root - b.root);
  const byId = new Map(sorted.map((q) => [q.id, q]));
  const seen: { ids: Set<number>; links: string[]; names: string[]; title: string; posts: Post[] }[] = [];
  const candidates = [];
  for (const { selected, body, features, ...info } of ranked) {
    const posts = [
      byId.get(info.root)!,
      ...[...selected]
        .filter((id) => id !== info.root)
        .sort((a, b) => a - b)
        .map((id) => byId.get(id)!),
    ];
    const links = urls(body);
    const names = [...new Set(topicNames(body))];
    const title =
      body
        .replace(linkPattern, '')
        .replace(/>>\d+/g, '')
        .split('\n')
        .find((s) => s.length >= 8)
        ?.slice(0, 60) ?? '';
    const same = seen.find((prev) => sameStory(posts, prev.posts));
    if (same) {
      // Retain the second source and its direct replies as a unit when space permits.
      if (same.posts.length <= 12) {
        for (const post of posts) {
          if (same.posts.length >= 14) break;
          if (
            !same.ids.has(post.id) &&
            (post.id === info.root || anchors(post.body, post.id - 1).includes(info.root))
          ) {
            same.ids.add(post.id);
            same.posts.push(post);
          }
        }
        same.posts.splice(1, same.posts.length - 1, ...same.posts.slice(1).sort((a, b) => a.id - b.id));
      }
      continue;
    }
    // Lower ranks can still contribute posts to a retained story.
    if (candidates.length >= limit) continue;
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
    seen.push({ ids: selected, links, names, title, posts });
    candidates.push({ ...info, posts });
  }
  return { threshold, aboveThreshold: ranked.length, candidates };
}

export function extractTopics(posts: Post[], vtuber = false, weights: Model = model) {
  return rankTopics(prepareTopics(posts, vtuber), vtuber ? weights : undefined);
}
