export type Post = { id: number; body: string };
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

function words(body: string) {
  const text = body.normalize('NFKC').replace(/https?:\/\/\S+|@\w+/g, '');
  return new Set(
    text
      .match(/[一-龠々]{2,}|[ァ-ヶー]{3,}|[a-zA-Z]{4,}|[ぁ-ん]{4,}/g)
      ?.filter(
        (w) => !/^(公式|配信|今日|明日|公開|動画|こちら|します|ください|ありがとう|ございます)/.test(w),
      ),
  );
}

export function extractTopics(posts: Post[]) {
  const sorted = posts.filter((p) => !noise(p)).sort((a, b) => a.id - b.id);
  const replies = new Map<number, Post[]>();
  const terms = new Map(sorted.map((p) => [p.id, words(p.body)]));
  for (const p of sorted) {
    for (const parent of anchors(p.body, p.id - 1)) {
      const children = replies.get(parent) ?? [];
      children.push(p);
      replies.set(parent, children);
    }
  }

  const ranked = sorted
    .map((p, index) => {
      const direct = replies.get(p.id)?.length ?? 0;
      const link = /https?:\/\//i.test(p.body);
      const media =
        /https?:\/\/(?:[^/\s]+\.)?(?:youtube\.com|youtu\.be|x\.com|twitter\.com|news\.|imgur\.com)|https?:\/\/\S+(?:\.(?:png|jpe?g|webp|gif)|\/news\/)/i.test(
          p.body,
        );
      return { root: p.id, index, direct, score: direct * 3 + (link ? 2 : 0) + (media ? 2 : 0) };
    })
    .filter((p) => p.score >= threshold)
    .sort((a, b) => b.score - a.score || a.root - b.root);

  const chains = ranked.map(({ index, root, ...stats }) => {
    const chain = new Set([root]);
    let level = [root];
    for (let depth = 0; depth < 3; depth++) {
      level = level
        .flatMap((n) => replies.get(n) ?? [])
        .map((p) => p.id)
        .filter((id) => !chain.has(id));
      level = [...new Set(level)];
      level.forEach((id) => chain.add(id));
    }
    return { index, root, ...stats, chain };
  });
  // Prefer the ancestor even when an intermediate reply has more votes.
  const descendants = new Set(chains.flatMap((c) => [...c.chain].slice(1)));
  const used = new Set<number>();
  const candidates = [];
  for (const { index, chain, ...candidate } of chains) {
    if (descendants.has(candidate.root) || [...chain].some((id) => used.has(id))) continue;
    chain.forEach((id) => used.add(id));
    const related = sorted
      .slice(index + 1, index + 16)
      .filter(
        (p) =>
          p.id <= candidate.root + 15 &&
          !chain.has(p.id) &&
          !/>>\d/.test(p.body.normalize('NFKC')) &&
          [...terms.get(candidate.root)!].some((word) => terms.get(p.id)!.has(word)),
      )
      .slice(0, 4);
    const selected = new Set([...chain, ...related.map((p) => p.id)].slice(0, 40));
    candidates.push({ ...candidate, posts: sorted.filter((p) => selected.has(p.id)) });
  }
  return { threshold, aboveThreshold: ranked.length, candidates };
}
