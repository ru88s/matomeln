import type { Post } from './topic-extract';

/** The two title styles used by the topic-extract CLI. */
export type Style = 'life' | 'vtuber';

const MAX_TITLE_CODE_POINTS = 40;

type NameRule = { canonical: string; affiliation: string; aliases: readonly string[] };

/*
 * Keep this list deliberately small and distinctive.  It is used to join
 * nearby candidates, so generic words such as 「公式」「配信」「社長」 must not
 * become topic keys.  Aliases are normalized to one spelling before they are
 * returned.
 */
const TOPIC_NAME_RULES: readonly NameRule[] = [
  {
    canonical: 'エクス・アルビオ',
    affiliation: 'にじさんじ',
    aliases: ['エクス・アルビオ', 'エクスアルビオ', 'エビオ'],
  },
  {
    canonical: 'レイン・パターソン',
    affiliation: 'にじさんじ',
    aliases: ['レイン・パターソン', 'レインパターソン', 'パタち'],
  },
  {
    canonical: 'ベルモット・ベルーナ',
    affiliation: 'ぶいぱい',
    aliases: ['ベルモット・ベルーナ', 'ベルモットベルーナ', 'ベルB'],
  },
  {
    canonical: 'アンジュ・カトリーナ',
    affiliation: 'にじさんじ',
    aliases: ['アンジュ・カトリーナ', 'アンジュカトリーナ', 'アンジュ', 'カトリーナ'],
  },
  {
    canonical: 'ニュイ・ソシエール',
    affiliation: 'にじさんじ',
    aliases: ['ニュイ・ソシエール', 'ニュイソシエール', 'おニュイ'],
  },
  {
    canonical: '壱百満天原サロメ',
    affiliation: 'にじさんじ',
    aliases: ['壱百満天原サロメ', 'サロメ嬢', 'サロメ'],
  },
  { canonical: '葉加瀬冬雪', affiliation: 'にじさんじ', aliases: ['葉加瀬冬雪', '葉加瀬', 'はかちぇ'] },
  { canonical: '葉山舞鈴', affiliation: 'にじさんじ', aliases: ['葉山舞鈴', '葉山'] },
  { canonical: '夜見れな', affiliation: 'にじさんじ', aliases: ['夜見れな', '夜見さん', '夜見'] },
  { canonical: '椎名唯華', affiliation: 'にじさんじ', aliases: ['椎名唯華', '椎名さん', '椎名'] },
  { canonical: '栞葉るり', affiliation: 'にじさんじ', aliases: ['栞葉るり', '栞葉'] },
  { canonical: '御子神琴音', affiliation: 'にじさんじ', aliases: ['御子神琴音', '琴音さん'] },
  { canonical: '蝸堂みかる', affiliation: 'にじさんじ', aliases: ['蝸堂みかる', 'みかるん', 'みかる'] },
  { canonical: '音霊魂子', affiliation: 'あおぎり高校', aliases: ['音霊魂子', '魂子'] },
  { canonical: '神楽すず', affiliation: '.LIVE', aliases: ['神楽すず', 'シスターすず'] },
  { canonical: '珠乃井ナナ', affiliation: 'にじさんじ', aliases: ['珠乃井ナナ', 'ナナたま', 'ななたま'] },
  { canonical: '湖南みあ', affiliation: 'ななしいんく', aliases: ['湖南みあ', 'みあち'] },
  { canonical: '紫宮るな', affiliation: 'ぶいすぽ', aliases: ['紫宮るな', '紫宮', 'ブル宮'] },
  { canonical: '千燈ゆうひ', affiliation: 'ぶいすぽ', aliases: ['千燈ゆうひ', '千燈'] },
  { canonical: 'もちひよこ', affiliation: '個人勢', aliases: ['もちひよこ', 'もちひよちゃん', 'もちひよ'] },
  { canonical: '栗駒こまる', affiliation: 'あおぎり高校', aliases: ['栗駒こまる'] },
  { canonical: '一橋綾人', affiliation: 'にじさんじ', aliases: ['一橋綾人'] },
  { canonical: '叢雲カゲツ', affiliation: 'にじさんじ', aliases: ['叢雲カゲツ', 'カゲツ'] },
  { canonical: '舞元啓介', affiliation: 'にじさんじ', aliases: ['舞元啓介', '舞元'] },
  { canonical: '葛葉', affiliation: 'にじさんじ', aliases: ['葛葉', 'もりお'] },
  { canonical: '不破湊', affiliation: 'にじさんじ', aliases: ['不破湊', '不破'] },
  {
    canonical: 'ローレン・イロアス',
    affiliation: 'にじさんじ',
    aliases: ['ローレン・イロアス', 'ローレン', 'ロレ'],
  },
  { canonical: '酒寄颯馬', affiliation: 'にじさんじ', aliases: ['酒寄颯馬', '酒寄'] },
  { canonical: '塚原', affiliation: 'にじクアドラ', aliases: ['塚原'] },
  { canonical: '天宮こころ', affiliation: 'にじさんじ', aliases: ['天宮こころ', 'あまみゃ'] },
  { canonical: '健屋花那', affiliation: 'にじさんじ', aliases: ['健屋花那', '健屋'] },
  { canonical: '山田龍一郎', affiliation: 'にじさんじ', aliases: ['山田龍一郎'] },
  { canonical: '鈴原るる', affiliation: 'にじさんじ', aliases: ['鈴原るる', 'るるちゃん'] },
  { canonical: '森中花咲', affiliation: 'にじさんじ', aliases: ['森中花咲', '森中'] },
  { canonical: '月ノ美兎', affiliation: 'にじさんじ', aliases: ['月ノ美兎', '月ノ'] },
  { canonical: '剣持刀也', affiliation: 'にじさんじ', aliases: ['剣持刀也', '剣持'] },
  { canonical: '加賀美ハヤト', affiliation: 'にじさんじ', aliases: ['加賀美ハヤト', '加賀美'] },
  { canonical: '甲斐田晴', affiliation: 'にじさんじ', aliases: ['甲斐田晴', '甲斐田'] },
  { canonical: '社築', affiliation: 'にじさんじ', aliases: ['社築'] },
  { canonical: '花畑チャイカ', affiliation: 'にじさんじ', aliases: ['花畑チャイカ', 'チャイカ'] },
  { canonical: '笹木咲', affiliation: 'にじさんじ', aliases: ['笹木咲', '笹木'] },
  {
    canonical: 'リゼ・ヘルエスタ',
    affiliation: 'にじさんじ',
    aliases: ['リゼ・ヘルエスタ', 'リゼヘルエスタ', 'リゼ'],
  },
  { canonical: '戌亥とこ', affiliation: 'にじさんじ', aliases: ['戌亥とこ', '戌亥'] },
  { canonical: '兎田ぺこら', affiliation: 'ホロライブ', aliases: ['兎田ぺこら', 'ぺこら'] },
  { canonical: '宝鐘マリン', affiliation: 'ホロライブ', aliases: ['宝鐘マリン', 'マリン船長'] },
  { canonical: '星街すいせい', affiliation: 'ホロライブ', aliases: ['星街すいせい', 'すいせい'] },
  { canonical: 'さくらみこ', affiliation: 'ホロライブ', aliases: ['さくらみこ', 'みこち'] },
  { canonical: '白上フブキ', affiliation: 'ホロライブ', aliases: ['白上フブキ', 'フブキ'] },
  { canonical: '大空スバル', affiliation: 'ホロライブ', aliases: ['大空スバル', 'スバル'] },
  { canonical: '博衣こより', affiliation: 'ホロライブ', aliases: ['博衣こより', 'こより'] },
  { canonical: '周防パトラ', affiliation: '個人勢', aliases: ['周防パトラ', 'パトラ'] },
  { canonical: '因幡はねる', affiliation: 'ななしいんく', aliases: ['因幡はねる', 'ねるちゃん'] },
  { canonical: '橘ひなの', affiliation: 'ぶいすぽ', aliases: ['橘ひなの', 'ひなの'] },
  { canonical: '一ノ瀬うるは', affiliation: 'ぶいすぽ', aliases: ['一ノ瀬うるは', '一ノ瀬'] },
  { canonical: '花芽すみれ', affiliation: 'ぶいすぽ', aliases: ['花芽すみれ'] },
  { canonical: '猫汰つな', affiliation: 'ぶいすぽ', aliases: ['猫汰つな'] },
  { canonical: '小森めと', affiliation: 'ぶいすぽ', aliases: ['小森めと'] },
  { canonical: '英リサ', affiliation: 'ぶいすぽ', aliases: ['英リサ'] },
  { canonical: '藍沢エマ', affiliation: 'ぶいすぽ', aliases: ['藍沢エマ', 'エマ'] },

  { canonical: 'ルンルン', affiliation: 'にじさんじ', aliases: ['るんちょま', 'ちょまちゃん', 'ちょま'] },
  { canonical: '渋谷ハル', affiliation: 'ネオポルテ', aliases: ['渋谷ハル', '渋ハル'] },
  { canonical: '緋月ゆい', affiliation: 'ネオポルテ', aliases: ['緋月ゆい'] },
  { canonical: '宗谷いちか', affiliation: 'ななしいんく', aliases: ['宗谷いちか'] },
  { canonical: '柚原いづみ', affiliation: 'ななしいんく', aliases: ['柚原いづみ'] },
  { canonical: '飛良ひかり', affiliation: 'ななしいんく', aliases: ['飛良ひかり'] },
];

const groups: Record<string, RegExp> = {
  にじさんじ: /にじさんじ|NIJISANJI|にじなな|にじバラ|にじクイ|にじきみ|エニーカラー|ANYCOLOR/i,
  ぶいすぽ: /ぶいすぽ|vspo/i,
  ぶいぱい: /ぶいぱい/,
  ななしいんく: /ななしいんく|ななし(?:公式|所属|勢)|774inc/i,
  あおぎり高校: /あおぎり(?:高校|公式|メンバー)/,
  にじクアドラ: /にじクアドラ/,
  '.LIVE': /\.LIVE\b|どっとライブ/i,
  ネオポルテ: /ネオポルテ|neo[ -]?porte/i,
  すぺしゃりて: /すぺしゃりて|specialite/i,
  ホロライブ: /ホロライブ|hololive|ホロメン|ホロ公式/i,
  ひよクロ: /ひよクロ|緋翼のクロスピース/,
  mekPark: /mekpark|めくぱ/i,
  UltraLMTM: /UltraLMTM/i,
  個人勢: /個人勢|個人V(?:Tuber)?\b/i,
};
const games = ['APEX', 'VALORANT', 'マイクラ', 'スト6', 'ポーカーチェイス'];
const topics = ['ゲーム', '歌枠', 'コラボ', 'グッズ', '雑談'];
const labels = [...Object.keys(groups), ...games, ...topics];
function people(body: string) {
  const text = body.normalize('NFKC').replace(/\s/g, '');
  return TOPIC_NAME_RULES.filter((rule) => rule.aliases.some((a) => text.includes(a)));
}
export function topicNames(body: string) {
  return people(body).map((rule) => rule.canonical);
}

/** Restore referenced parents, then conservatively fill an LLM selection. */
export function completeTopicSelection(
  posts: Post[],
  ids: number[],
  getAnchors: (body: string, max: number) => number[],
  fill: boolean,
) {
  if (!posts.length) return [];
  const available = new Map(posts.map((post) => [post.id, post]));
  const keep = new Set([posts[0].id, ...ids.filter((id) => available.has(id))]);
  const restore = () => {
    const queue = [...keep];
    for (let i = 0; i < queue.length; i++) {
      const post = available.get(queue[i]);
      if (!post) continue;
      for (const parent of getAnchors(post.body, post.id - 1)) {
        if (available.has(parent) && !keep.has(parent)) {
          keep.add(parent);
          queue.push(parent);
        }
      }
    }
  };
  restore();
  if (fill && keep.size < 10) {
    const generic = /^(?:配信|実況|公式|動画|ゲーム|かわいい|可愛い|面白い|ありがとう|おめでとう|すごい|これ|それ|みんな)$/;
    const features = (body: string) => {
      const clean = body.normalize('NFKC').replace(/https?:\/\/\S+|>>\s*\d+(?:\s*[-–〜~]\s*\d+)?/gi, '');
      const words = clean.match(/[ァ-ヶー]{3,}|[一-龯々]{2,}|[A-Za-z0-9]{4,}/g) ?? [];
      return new Set([...topicNames(clean), ...words.filter((word) => !generic.test(word))]);
    };
    // Only compare against the original model selection, so additions cannot
    // gradually drift into a neighbouring conversation.
    const reference = posts.filter((post) => keep.has(post.id));
    const referenceFeatures = new Set(reference.flatMap((post) => [...features(post.body)]));
    for (const post of posts) {
      if (keep.size >= 10) break;
      if (keep.has(post.id)) continue;
      const parents = getAnchors(post.body, post.id - 1);
      if (!parents.some((id) => keep.has(id))) continue;
      if (![...features(post.body)].some((word) => referenceFeatures.has(word))) continue;
      keep.add(post.id);
      restore();
    }
  }
  return posts.filter((post) => keep.has(post.id));
}

function affiliation(body: string) {
  const hit = Object.entries(groups)
    .map(([label, re]) => ({ label, index: body.search(re) }))
    .filter((x) => x.index >= 0)
    .sort((a, b) => a.index - b.index)[0];
  return hit?.label ?? people(body)[0]?.affiliation;
}

function repliesTo(body: string, id: number) {
  return [...body.normalize('NFKC').matchAll(/>>\s*(\d+)/g)].some((match) => Number(match[1]) === id);
}

export function group(posts: Post[]) {
  const [root, ...replies] = posts.map((p) => p.body.normalize('NFKC').replace(/https?:\/\/\S+/gi, ''));
  const known = affiliation(root);
  if (known) return known;
  const votes = new Map<string, number>();
  for (const body of replies) {
    const name = affiliation(body);
    if (name) votes.set(name, (votes.get(name) ?? 0) + (repliesTo(body, posts[0].id) ? 2 : 1));
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? games.find((g) => root.toUpperCase().includes(g));
}

const banned =
  /いたします|ございます|開催します|に関するお知らせ|詳細は|チェックして|ツリーを|\[開始\]|\d+時より|反応が集ま|反響を呼|話題に(?:なる|なった|！|$)|注目が集ま|ニュース|速報|ネットの反応|反応まとめ|について(?:解説|まとめ)?[。！？!?]*$|と発表した|が判明した/;
export function titlePrompt(posts: Post[], style: Style) {
  if (style === 'life')
    return '生活系ブログ。所属の【】は使わず、何が起きたか伝わる40文字以内の口語。例「久々にヒールを履いたら駅まで歩けなかった」「洗濯物ってみんなどこに干してる？」';
  const label = group(posts);
  return [
    'まとめブログの見出しを1本。【所属】の直後にオチ。全体で25〜30字目安、最大40字。',
    label
      ? '冒頭は【' + label + '】で固定。'
      : '資料に根拠がある所属か話題を選ぶ。候補は' + labels.join('、') + '。不明なら【雑談】。',
    '起点の短い発言を話者名「原文」で引用するか、起点への返信の中で最も盛り上がった一言を口語のまま使う。返信を本人の発言にしない。憶測や事実を足さない。',
    '悪い例「企画に反響が集まる」「配信について」「名前🍌所属 @ID (日付)」。ニュース調、ID、日付、絵文字、URL、二重の【】、語尾の重複は禁止。',
    '文体の例（内容は流用しない。原文にない草は足さない）',
    '【にじさんじ】要望通りのダンス来て草',
    '【にじさんじ】今ダウンロードフォルダ民って何人おるんや？',
    '【にじさんじ】かわいい 「エルニーニョを感じますな」好き',
    '【にじさんじ】並べると椎名さんだけにじクイ関係なくて草',
    '【にじさんじ】さくゆい、ある',
    '【ななしいんく】みあち「オムハヤシ作れます」',
    '【ぶいすぽ】ぶいすぽっ！ダーツ対決！これはブル宮',
    '【にじクアドラ】ロレ酒寄の組み合わせが一番強いか？',
  ].join('\n');
}

const metadata =
  /https?:\/\/\S+|[＠@]\w+|[＃#][\p{L}\d_]+|(?:\d{4}[-年/.]\d{1,2}[-月/.]|\d{1,2}[月/])\d{1,2}日?|\d{1,2}:\d\d(?::\d\d)?|\p{Extended_Pictographic}|(?![0-9#*])\p{Emoji_Component}|�/gu;

function polish(s: string) {
  return s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:草){2,}([!！?？]*)$/u, '草$1')
    .replace(/(です|だよ|やん|だな|する|った|ます|やろ|ですか)\1+([!！?？]*)$/u, '$1$2')
    .replace(/[、,。…]+$/u, '');
}

function usable(text: string) {
  return (
    /[\p{L}\d]/u.test(text) &&
    !banned.test(text) &&
    !/[【】]|>>\d|[、,のをとがはにでへ]$/u.test(text) &&
    !/(?:について|という|に関する)$/.test(text)
  );
}

export function fallbackTitle(posts: Post[], style: Style) {
  const prefix =
    style === 'life'
      ? ''
      : '【' + (group(posts) ?? topics.find((t) => posts[0].body.includes(t)) ?? '雑談') + '】';
  const max = MAX_TITLE_CODE_POINTS - [...prefix].length;
  const options: { text: string; score: number }[] = [];
  for (const [index, post] of posts.entries()) {
    let speaker: string | undefined;
    const direct = repliesTo(post.body, posts[0].id);
    for (const line of post.body.split(/\r?\n/)) {
      if (/[＠@]\w+/.test(line)) {
        speaker = people(line.split(/[＠@]/)[0])[0]?.canonical;
        continue;
      }
      const text = polish(
        line
          .replace(/[０-９]/g, (digit) => digit.normalize('NFKC'))
          .replace(metadata, '')
          .replace(/>>\d+(?:-\d+)?|【[^】]*】|[（(]\s*[)）]/g, ''),
      );
      if (!usable(text) || /^(とか|▼|▽)|[─]{2,}/.test(text)) continue;
      const quote =
        speaker && !index && style === 'vtuber' && !/[「」]/.test(text) ? speaker + '「' + text + '」' : '';
      speaker = undefined;
      const length = [...text].length;
      if (quote && [...quote].length <= max) options.push({ text: quote, score: 10 });
      const reaction = /草|好き|マジ|やろ|やん|すぎ|[!?！？]/.test(text);
      const score =
        (index === 0 ? 4 : direct ? 3 : 0) +
        (reaction ? 3 : 0) +
        (length >= 8 && length <= max ? 2 : 0) -
        (length > max ? 8 : 0);
      options.push({ text, score });
    }
  }
  const text = options.sort((a, b) => b.score - a.score)[0]?.text ?? 'この投稿、どう思う？';
  return prefix + ([...text].length > max ? [...text].slice(0, max - 1).join('') + '…' : text);
}

export function chooseTitle(value: unknown, posts: Post[], style: Style) {
  const title = typeof value === 'string' ? value.trim() : '';
  const fallback = () => fallbackTitle(posts, style);
  if (
    !title ||
    /[\r\n]/.test(title) ||
    title.normalize('NFKC').replace(metadata, '') !== title.normalize('NFKC')
  )
    return fallback();
  if (style === 'life')
    return !title.startsWith('【') && [...title].length <= MAX_TITLE_CODE_POINTS && !banned.test(title)
      ? title
      : fallback();
  const match = /^【([^【】\s]+)】(.+)$/.exec(title);
  if (!match || [...title].length > MAX_TITLE_CODE_POINTS) return fallback();
  const [, raw, body] = match;
  const label = group(posts) ?? (labels.includes(raw) ? raw : raw === 'ななし' ? 'ななしいんく' : undefined);
  const text = polish(body);
  if (!label || !usable(text) || text.startsWith(label + ' ')) return fallback();
  const result = '【' + label + '】' + text;
  return [...result].length <= MAX_TITLE_CODE_POINTS ? result : fallback();
}
