# トピック切り出し試作

CLI専用。起点を先頭に置き、引用と照合できるよう表示番号と本文のアンカーは元の番号を保持する。ブログへの投稿処理はない。

## 実行

Node.js 24で検証。リポジトリ直下で依存をインストールしてから実行する。

```sh
npx tsx scripts/topic-extract-trial.ts vyoutuber2 1796725922 --no-llm --limit 10
npx tsx scripts/topic-extract-blog.ts
npx tsx scripts/topic-extract-compare.ts
npx tsx scripts/topic-extract-trial.ts https://kizuna.5ch.io/test/read.cgi/ms/1793306732/ --no-llm
node --test scripts/test-topic-extract.cjs
npx tsc --noEmit
```

Mac miniでOllamaに gemma4:12b を用意し、次を実行する。OLLAMA_URL の既定値は http://localhost:11434 。

```sh
OLLAMA_URL=http://localhost:11434 npx tsx scripts/topic-extract-trial.ts https://bbs.jpnkn.com/test/read.cgi/vyoutuber2/1796725922/ --limit 10
npx tsx scripts/topic-extract-compare.ts
```

出力先はGit管理外の `output/topic-extract-trial/`。試作は trial.json と trial.html、既女は life.json と life.html を上書きする。Gemmaでタイトル、短い要約、採用番号を生成し、起点と必要な中間返信を復元する。記事ごとの seconds は生成秒数。未生成・失敗時は null で、起点抜粋と選別前のレスを表示する。今回の環境ではOllamaに接続できず、模擬応答で選別とHTMLを確認した。実モデルの品質と速度は未測定。

比較先を再取得する場合はブログ一覧の開始ページを引数に指定できる。例として `npx tsx scripts/topic-extract-blog.ts 10` は10〜29ページを調べる。一覧は移動するので掲載日に合わせて調整する。10644のURLを含む記事からタイトル・URL・先頭レスの短い抜粋・レス番号列・件数・文字数を blog.json に保存する。比較だけなら既存の blog.json があればよい。compare.html は試作と対象記事の起点、各レスの平均文字数、本文総文字数、件数を並べる。

## 取得方法

- [vyoutuber2 の一覧](https://bbs.jpnkn.com/vyoutuber2/subject.txt) は `/<板>/subject.txt`、[DAT](https://bbs.jpnkn.com/vyoutuber2/dat/1796725922.dat) は `/<板>/dat/<キー>.dat`。ともにcurlで取得し、Shift_JIS（CP932）として日本語を確認。TextDecoderで復号する。
- スレURLは `/test/read.cgi/<板>/<キー>/`。一覧外でも次スレの1番の前スレリンクからキーをたどれる。10583から見つけた[10582の通常DAT](https://bbs.jpnkn.com/vyoutuber2/dat/1791598824.dat) は一覧外でHTTP 200、1,001レス。/vyoutuber2/kako/ は404。通常DAT自体が削除された場合の復元は未対応。

## 2026年12月13日の結果

[なんJVYoutuber部10644](https://bbs.jpnkn.com/test/read.cgi/vyoutuber2/1796725922/)（1796725922、12月8日夜〜9日夜）の1,001レスを対象にした。半角・全角と範囲アンカーを展開し、同一レスからの参照は1票。直接返信1件3点、URLあり2点、画像・ニュース・YouTube・X等は追加2点。テンプレ、次スレ、反復投稿、AAなどを簡易除外した。深さ3までの返信をたどり、同じチェーンは祖先を優先する。起点後15レス以内で語が一致するアンカーなしのレスを最大4件補い、全体で最大40件。

| スレ | レス数 | 6点以上 | 重複除外後 | 10レス以上 |
|---|---:|---:|---:|---:|
| 10644 | 1,001 | 78 | 73 | 1 |
| [40代の奥様 58人目](https://kizuna.5ch.io/test/read.cgi/ms/1793306732/) | 907 | 43 | 32 | 2 |

既女は lib/5ch-api.ts の fetch5chThread でDenoへの接続に失敗。Nodeでは相対URLの代替経路も使えず、5ch.ioのDATを直接取得して同ライブラリの parseDatFile に渡し、10本を出力した。

[まとめるよん](https://vtuber-matomeruyon.blog.jp/) の一覧1〜20ページ（12月8日16:30〜13日16:30）の200記事中、対象スレへのリンクがある46記事を確認。先頭レスの冒頭をDATと照合した。レス数と文字数は別スレからの追記を含む記事全体で、見出し・要約を除く。後日掲載分は調査範囲外。

- 上位10本は3〜10レス、平均5.5レス。起点一致は8/46（17.4%）。±3以内を含めると13/46（28.3%）。近接は同一話題を保証せず、同じ試作に複数記事が対応し得る。
- 上位34候補の一致は17/46、全73候補では26/46。候補数だけなら34本分あるが、10レス以上は1件で、日産34本の見込みは立たない。
- 例として[にじなな #568](https://vtuber-matomeruyon.blog.jp/archives/31989892.html) は比較先45レス、試作10レス。実況のアンカーなしの反応や別スレへの続きを取り逃す。次の検証では固有名詞の別表記、配信URLの一致、投稿時刻を使った関連判定と、誤って別話題を混ぜる割合を調べたい。
