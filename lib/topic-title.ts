import type { Post } from './topic-extract';

/** The two title styles used by the topic-extract CLI. */
export type Style = 'life' | 'vtuber';

const MAX_TITLE_CODE_POINTS = 40;

type NameRule = { canonical: string; aliases: readonly string[] };

/*
 * Keep this list deliberately small and distinctive.  It is used to join
 * nearby candidates, so generic words such as 「公式」「配信」「社長」 must not
 * become topic keys.  Aliases are normalized to one spelling before they are
 * returned.
 */
const TOPIC_NAME_RULES: readonly NameRule[] = [
  { canonical: 'エクス・アルビオ', aliases: ['エクス・アルビオ', 'エクスアルビオ', 'エビオ'] },
  { canonical: 'レイン・パターソン', aliases: ['レイン・パターソン', 'レインパターソン', 'パタち'] },
  { canonical: 'ベルモット・ベルーナ', aliases: ['ベルモット・ベルーナ', 'ベルモットベルーナ', 'ベルB'] },
  {
    canonical: 'アンジュ・カトリーナ',
    aliases: ['アンジュ・カトリーナ', 'アンジュカトリーナ', 'アンジュ', 'カトリーナ'],
  },
  { canonical: 'ニュイ・ソシエール', aliases: ['ニュイ・ソシエール', 'ニュイソシエール', 'おニュイ'] },
  { canonical: '壱百満天原サロメ', aliases: ['壱百満天原サロメ', 'サロメ嬢', 'サロメ'] },
  { canonical: '葉加瀬冬雪', aliases: ['葉加瀬冬雪', '葉加瀬'] },
  { canonical: '葉山舞鈴', aliases: ['葉山舞鈴', '葉山'] },
  { canonical: '夜見れな', aliases: ['夜見れな', '夜見さん', '夜見'] },
  { canonical: '椎名唯華', aliases: ['椎名唯華', '椎名さん', '椎名'] },
  { canonical: '栞葉るり', aliases: ['栞葉るり', '栞葉'] },
  { canonical: '御子神琴音', aliases: ['御子神琴音', '琴音さん'] },
  { canonical: '蝸堂みかる', aliases: ['蝸堂みかる', 'みかるん', 'みかる'] },
  { canonical: '音霊魂子', aliases: ['音霊魂子', '魂子'] },
  { canonical: '神楽すず', aliases: ['神楽すず', 'シスターすず'] },
  { canonical: '珠乃井ナナ', aliases: ['珠乃井ナナ', 'ナナたま', 'ななたま'] },
  { canonical: '湖南みあ', aliases: ['湖南みあ', 'みあち'] },
  { canonical: '紫宮るな', aliases: ['紫宮るな', '紫宮', 'ブル宮'] },
  { canonical: '千燈ゆうひ', aliases: ['千燈ゆうひ', '千燈'] },
  { canonical: 'もちひよこ', aliases: ['もちひよこ', 'もちひよちゃん', 'もちひよ'] },
  { canonical: '栗駒こまる', aliases: ['栗駒こまる'] },
  { canonical: '一橋綾人', aliases: ['一橋綾人'] },
  { canonical: '叢雲カゲツ', aliases: ['叢雲カゲツ', 'カゲツ'] },
  { canonical: '舞元啓介', aliases: ['舞元啓介', '舞元'] },
  { canonical: '葛葉', aliases: ['葛葉', 'もりお'] },
  { canonical: '不破湊', aliases: ['不破湊', '不破'] },
  { canonical: 'ローレン・イロアス', aliases: ['ローレン・イロアス', 'ローレン', 'ロレ'] },
  { canonical: '酒寄颯馬', aliases: ['酒寄颯馬', '酒寄'] },
  { canonical: '塚原', aliases: ['塚原'] },
  { canonical: '天宮こころ', aliases: ['天宮こころ', 'あまみゃ'] },
  { canonical: '健屋花那', aliases: ['健屋花那', '健屋'] },
  { canonical: '山田龍一郎', aliases: ['山田龍一郎'] },
  { canonical: '鈴原るる', aliases: ['鈴原るる', 'るるちゃん'] },
  { canonical: '森中花咲', aliases: ['森中花咲', '森中'] },
  { canonical: '月ノ美兎', aliases: ['月ノ美兎', '月ノ'] },
  { canonical: '剣持刀也', aliases: ['剣持刀也', '剣持'] },
  { canonical: '加賀美ハヤト', aliases: ['加賀美ハヤト', '加賀美'] },
  { canonical: '甲斐田晴', aliases: ['甲斐田晴', '甲斐田'] },
  { canonical: '社築', aliases: ['社築'] },
  { canonical: '花畑チャイカ', aliases: ['花畑チャイカ', 'チャイカ'] },
  { canonical: '笹木咲', aliases: ['笹木咲', '笹木'] },
  { canonical: 'リゼ・ヘルエスタ', aliases: ['リゼ・ヘルエスタ', 'リゼヘルエスタ', 'リゼ'] },
  { canonical: '戌亥とこ', aliases: ['戌亥とこ', '戌亥'] },
  { canonical: '兎田ぺこら', aliases: ['兎田ぺこら', 'ぺこら'] },
  { canonical: '宝鐘マリン', aliases: ['宝鐘マリン', 'マリン船長'] },
  { canonical: '星街すいせい', aliases: ['星街すいせい', 'すいせい'] },
  { canonical: 'さくらみこ', aliases: ['さくらみこ', 'みこち'] },
  { canonical: '白上フブキ', aliases: ['白上フブキ', 'フブキ'] },
  { canonical: '大空スバル', aliases: ['大空スバル', 'スバル'] },
  { canonical: '博衣こより', aliases: ['博衣こより', 'こより'] },
  { canonical: '周防パトラ', aliases: ['周防パトラ', 'パトラ'] },
  { canonical: '因幡はねる', aliases: ['因幡はねる'] },
  { canonical: '橘ひなの', aliases: ['橘ひなの', 'ひなの'] },
  { canonical: '一ノ瀬うるは', aliases: ['一ノ瀬うるは', '一ノ瀬'] },
  { canonical: '花芽すみれ', aliases: ['花芽すみれ'] },
  { canonical: '猫汰つな', aliases: ['猫汰つな'] },
  { canonical: '小森めと', aliases: ['小森めと'] },
  { canonical: '英リサ', aliases: ['英リサ'] },
  { canonical: '藍沢エマ', aliases: ['藍沢エマ', 'エマ'] },
];

// 10644の46記事に出る表記を優先。略称は掲載先に合わせる。
const groups: Record<string, RegExp> = {
  にじさんじ: /にじさんじ|NIJISANJI|にじなな|にじバラ/i,
  ぶいすぽ: /ぶいすぽ|vspo/i,
  ぶいぱい: /ぶいぱい/,
  ななし: /ななしいんく|ななし(?:公式|所属)/,
  あおぎり高校: /あおぎり高校/,
  にじクアドラ: /にじクアドラ/,
  '.LIVE': /\.LIVE|どっとライブ/,
  ネオポルテ: /ネオポルテ|neo[ -]?porte/i,
  すぺしゃりて: /すぺしゃりて|specialite/i,
  ホロライブ: /ホロライブ|hololive/i,
  ひよクロ: /ひよクロ|緋翼のクロスピース/,
  mekPark: /mekpark|めくぱ/i,
  UltraLMTM: /UltraLMTM/i,
  個人勢: /個人勢/,
};
const games = ['APEX', 'VALORANT', 'マイクラ', 'スト6', 'ポーカーチェイス'];
export function topicNames(body: string) {
  const text = body.normalize('NFKC').replace(/\s/g, '');
  return TOPIC_NAME_RULES.filter((rule) => rule.aliases.some((a) => text.includes(a))).map(
    (rule) => rule.canonical,
  );
}

export function group(posts: Post[]) {
  const context = posts
    .slice(0, 6)
    .map((p) => p.body.normalize('NFKC').replace(/https?:\/\/\S+/gi, ''))
    .join('\n');
  if (/塚原|にじクアドラ/.test(posts[0].body)) return 'にじクアドラ';
  const hit = Object.entries(groups)
    .map(([label, re]) => ({ label, index: context.search(re) }))
    .filter((x) => x.index >= 0)
    .sort((a, b) => a.index - b.index)[0];
  if (hit) return hit.label;
  const names = topicNames(context);
  if (
    names.some((n) =>
      /^(葛葉|舞元啓介|葉加瀬冬雪|夜見れな|椎名唯華|月ノ美兎|剣持刀也|健屋花那|加賀美ハヤト|社築|壱百満天原サロメ)$/.test(
        n,
      ),
    )
  )
    return 'にじさんじ';
  if (
    names.some((n) =>
      /^(兎田ぺこら|宝鐘マリン|星街すいせい|さくらみこ|白上フブキ|大空スバル|博衣こより)$/.test(n),
    )
  )
    return 'ホロライブ';
  return games.find((g) => posts[0].body.toUpperCase().includes(g));
}

const banned =
  /反応が集ま|反響を呼|話題に(?:なる|なった|！|$)|注目が集ま|ニュース|速報|ネットの反応|反応まとめ/;
export function titlePrompt(posts: Post[], style: Style) {
  if (style === 'life')
    return '生活系ブログ。所属の【】は使わず、何が起きたか伝わる40文字以内の口語。例「久々にヒールを履いたら駅まで歩けなかった」「洗濯物ってみんなどこに干してる？」';
  const label = group(posts);
  return [
    '先頭レスを起点に、面白い一言やオチを会話から拾い、【所属・グループ名】＋口語で。例の内容を流用せず、事実を足さない。',
    label
      ? '冒頭は【' + label + '】で固定。'
      : '資料から所属かゲーム名を選ぶ。候補は' +
        [...Object.keys(groups), ...games, 'Vtuber'].join('、') +
        '。根拠がなければ【Vtuber】。',
    '参考46本は中央値30文字、草で終わるものが6本。全体で40文字以内。「〜に反応が集まる」などニュース調は禁止。',
    'ダンスが要望通りだった → 【にじさんじ】要望通りのダンス来て草',
    'カードの強さに驚く → 【にじさんじ】パワー3兆はかちぇ',
    '料理の発言を引用 → 【ななし】みあち「オムハヤシ作れます」',
    'ダーツの実況 → 【ぶいすぽ】ぶいすぽっ！ダーツ対決！これはブル宮',
  ].join('\n');
}

export function fallbackTitle(posts: Post[], style: Style) {
  const prefix = style === 'life' ? '' : '【' + (group(posts) ?? 'Vtuber') + '】';
  const excerpt = (body: string) =>
    body
      .replace(/https?:\/\/\S+|>>\d+|@\w+|\(\d{4}\/\d+\/\d+ [\d:]+\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^【[^】]+】/, '');
  const text = posts.map((p) => excerpt(p.body)).find((s) => s && !banned.test(s)) || 'この投稿、どう思う？';
  const chars = [...(prefix + text)];
  return chars.length > MAX_TITLE_CODE_POINTS ? chars.slice(0, 39).join('') + '…' : chars.join('');
}

export function chooseTitle(value: unknown, posts: Post[], style: Style) {
  const title = typeof value === 'string' ? value.trim() : '';
  const label = style === 'life' ? undefined : group(posts);
  const valid =
    style === 'life'
      ? !title.startsWith('【')
      : /^【[^【】\s]+】\s*\S/.test(title) && (!label || title.startsWith('【' + label + '】'));
  return valid &&
    title &&
    [...title].length <= MAX_TITLE_CODE_POINTS &&
    !banned.test(title) &&
    !/[\r\n�]/.test(title)
    ? title
    : fallbackTitle(posts, style);
}
