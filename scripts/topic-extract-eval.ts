import { OllamaRun, DeadlineExceeded, ollamaOptions } from './topic-extract-ollama';
import { parseArgs } from 'node:util';
import { checkOllama, rerank, scoreTopics, selectPosts } from './topic-extract-rerank';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseDat, fetchJpnkn } from '../lib/jpnkn-api';
import { extractTopics, sameStory, similarTitles } from '../lib/topic-extract';
import { fallbackTitle } from '../lib/topic-title';
import { evaluate } from './topic-extract-metrics';
import { directory, escapeHtml as h } from './topic-extract-trial';
import { training, holdout, blogPath, ensureBlogs, resolveThreads } from './topic-extract-sources';
import { loadTopicModel, resolveModelFile } from './topic-model-file';

type Target = { root: number; title: string; url: string };
async function load({ number, key }: { number: string; key: string }) {
  const thread = holdout.includes(number)
    ? parseDat(new TextDecoder('shift_jis').decode(await readFile(`fixtures/topic-extract/${number}.dat`)))
    : await fetchJpnkn('vyoutuber2', key);
  if (!thread.title.normalize('NFKC').endsWith(number)) throw Error('スレ名不一致 ' + thread.title);
  const targets: Target[] = JSON.parse(await readFile(blogPath(number), 'utf8')).articles;
  if (holdout.includes(number) && targets.length < 20) throw Error(number + ' の記事が20件未満です');
  return { number, key, thread, targets };
}

type Input = Awaited<ReturnType<typeof load>>;
function measure(
  { number, key, thread, targets }: Input,
  candidates: ReturnType<typeof extractTopics>['candidates'],
  mode: string,
  seconds: number | null = null,
  scoring: number | null = null,
) {
  const top = candidates.slice(0, 10).map(({ root, posts }) => ({
    root,
    posts,
    title: fallbackTitle(posts, 'vtuber'),
    count: posts.length,
  }));
  const { top10, mean10, tenOrMore10 } = evaluate(
    top,
    targets.map((a) => a.root),
  );
  const articles = top.map((a, i) => ({
    ...a,
    duplicateOf: top.slice(0, i).find((b) => similarTitles(a.title, b.title) || sameStory(a.posts, b.posts))
      ?.root,
    matches: targets
      .filter((b) => Math.abs(b.root - a.root) <= 3)
      .sort((x, y) => Math.abs(x.root - a.root) - Math.abs(y.root - a.root)),
  }));
  const counts = top.map((a) => a.count).sort((a, b) => a - b);
  const mid = Math.floor(counts.length / 2);
  const metrics = {
    方式: mode,
    区分: training.includes(number) ? 'train' : holdout.includes(number) ? 'holdout' : '参考',
    DAT: thread.posts.length,
    近接: top10.precision3,
    完全: top10.precision,
    カバー率: top10.coverage3,
    平均: mean10,
    中央値: counts.length ? (counts[mid] + counts[Math.floor((counts.length - 1) / 2)]) / 2 : null,
    '採点秒/スレ': scoring === null ? null : +scoring.toFixed(3),
    '採点秒/本': scoring === null || !top.length ? null : +(scoring / top.length).toFixed(3),
    'LLM秒/本': seconds === null || !top.length ? null : +(seconds / top.length).toFixed(3),
    '10以上': tenOrMore10,
    '8未満': top.filter((a) => a.count < 8).length,
    重複: articles.filter((a) => a.duplicateOf !== undefined).length,
    'U+FFFD': (JSON.stringify(top).match(/\uFFFD/g) ?? []).length,
  };
  return { number, key, targetCount: targets.length, metrics, articles };
}

async function cvTable(model: Awaited<ReturnType<typeof loadTopicModel>>) {
  const raw = await readFile(directory + '/cv.json', 'utf8').catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  const cv = raw && JSON.parse(raw);
  if (!cv || JSON.stringify(cv.model) !== JSON.stringify(model)) return '<p>現モデルのCV記録なし</p>';
  const folds: { number: string; near: number; exact: number; mean: number }[] = cv.folds;
  const total = (key: 'near' | 'exact') => folds.reduce((s, f) => s + f[key], 0);
  return `<h2>交差検証（4スレで学習、1スレで検証）</h2>
  <p>${h(cv.variant)} · λ=${cv.lambda} · 件数加点 ${cv.bonus}。設定選択に使用。近接 ${total('near')}/50、完全 ${total('exact')}/50。</p>
  <table><tr><th>検証スレ</th><th>近接/10</th><th>完全/10</th><th>平均レス</th></tr>
  ${folds.map((f) => `<tr><td>${f.number}</td><td>${f.near}</td><td>${f.exact}</td><td>${f.mean}</td></tr>`).join('')}</table>`;
}

export async function main(args = process.argv.slice(2), output = directory) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...ollamaOptions,
      rerank: { type: 'string', default: 'none' },
      'score-weight': { type: 'string' },
      threads: { type: 'string' },
      'no-llm': { type: 'boolean' },
      'model-file': { type: 'string' },
    },
  });
  const model = await loadTopicModel(resolveModelFile(values['model-file']));
  const run = new OllamaRun(values);
  const mode = values.rerank;
  if (mode !== 'none' && mode !== 'gemma' && mode !== 'blend' && mode !== 'score')
    throw Error('--rerank=none|gemma|blend|score');
  const w = values['score-weight'];
  if (mode === 'score' ? w !== '0.25' && w !== '0.5' : w !== undefined)
    throw Error('--rerank=score 専用の必須指定 --score-weight=0.25|0.5');
  const weight = w === '0.5' ? 0.5 : 0.25;
  const label = mode === 'score' ? 'score_' + weight : mode;
  if (values['no-llm'] && mode !== 'none') throw Error('--no-llm は none 専用です');
  const names = [...positionals, ...(values.threads?.split(',') ?? [])];
  const threads = (await resolveThreads(names.length ? names : holdout)).filter((t) => t.number !== '10648');
  if (!threads.length) throw Error('評価スレがありません');
  if (mode !== 'none') {
    if (threads.some((t) => !holdout.includes(t.number)))
      throw Error('再ランク評価は未学習の評価スレ限定です');
  }
  await mkdir(output, { recursive: true });
  await ensureBlogs(threads);
  const cv = await cvTable(model);
  const results: (ReturnType<typeof measure> & {
    decision?: Awaited<ReturnType<typeof rerank>>['decision'];
  })[] = [];
  type Candidate = ReturnType<typeof extractTopics>['candidates'][number];
  let partial:
    | {
        number: string;
        decision?: (typeof results)[number]['decision'];
        scores?: Record<number, number | null>;
        edited: Candidate[];
      }
    | undefined;
  try {
    if (mode !== 'none') await checkOllama(run);
    for (const thread of threads) {
      run.guard();
      run.beginThread(thread.number);
      const scores: Record<number, number | null> = {};
      partial = { number: thread.number, edited: [], scores: mode === 'score' ? scores : undefined };
      const input = await load(thread);
      const { candidates } = extractTopics(input.thread.posts, true, model);
      results.push(measure(input, candidates, 'none'));
      if (mode === 'none') {
        partial = undefined;
        run.endThread();
        continue;
      }
      const start = performance.now();
      const { selected, decision } =
        mode === 'score'
          ? await scoreTopics(candidates, weight, output + '/score-cache', run, (root, score) => {
              scores[root] = score;
            })
          : await rerank(candidates, mode, run);
      const scoring = mode === 'score' ? (performance.now() - start) / 1000 : null;
      if (decision.missing)
        console.warn(
          thread.number,
          'モデル選出不足',
          decision.missing,
          mode === 'score' ? '件。5点で補完' : '件。既存順位で補完',
        );
      partial.decision = decision;
      delete partial.scores;
      const edited = partial.edited;
      for (const c of selected) edited.push({ ...c, posts: await selectPosts(c, run) });
      results.push({
        ...measure(input, edited, label, (performance.now() - start) / 1000, scoring),
        decision,
      });
      partial = undefined;
      run.endThread();
    }
  } catch (error) {
    if (!(error instanceof DeadlineExceeded)) throw error;
    console.warn(error.message);
    run.endThread();
  }
  const report = run.report();
  console.table(results.map((r) => ({ スレ: r.number, ...r.metrics })));
  const html = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>起点と見出しの比較</title>
<style>body{max-width:1160px;margin:auto;padding:2rem;font:16px/1.7 system-ui;color:#192f42}table{border-collapse:collapse;white-space:nowrap;width:100%}th,td{padding:.6rem;border-bottom:1px solid #ccd}th{background:#edf7f7}td{text-align:right}section{overflow:auto}a{color:#006566}article{padding:1rem 0;border-bottom:1px solid #ccd}p{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}</style>
<h1>上位10本の比較 · ${mode === 'none' ? 'none' : 'none / ' + label + ' · ' + h(run.model)}</h1>
${report.timedOut ? '<p>時間上限に到達。完了分のみ表示しています。</p>' : ''}<p>10648 進行中のため除外</p><p>近接とカバー率は±3レス。カバー率の分母は収集した記事数。重複は自動判定。見出しは抽出例。</p>
${cv}
${[...new Set(results.map((r) => r.metrics.区分))]
  .map(
    (
      kind,
    ) => `<h2>${kind === 'train' ? '学習5スレ（再学習後）' : kind === 'holdout' ? 'ホールドアウト（未学習）' : '参考'}</h2><section><table><tr><th>スレ</th>${Object.keys(
      results[0].metrics,
    )
      .map((k) => '<th>' + k + '</th>')
      .join('')}</tr>
${results
  .filter((r) => r.metrics.区分 === kind)
  .map(
    (r) =>
      `<tr><td><a href="#t${r.number}-${r.metrics.方式}">${r.number}</a></td>${Object.values(r.metrics)
        .map((v) => '<td>' + v + '</td>')
        .join('')}</tr>`,
  )
  .join('')}</table></section>`,
  )
  .join('')}
${results
  .map(
    (r) =>
      `<h2 id="t${r.number}-${r.metrics.方式}">${r.number} · ${r.metrics.方式}</h2>${r.decision ? `<p>モデル選出 ${r.decision.roots.map((id) => '#' + id).join(' ')} · 不足 ${r.decision.missing}件 · 試行 ${r.decision.attempts}回<br>${h(r.decision.reason)}</p>` : ''}${r.articles
        .map(
          (
            a,
          ) => `<article><strong>#${a.root} ${h(a.title)}</strong> ${a.duplicateOf ? '重複候補 #' + a.duplicateOf : ''}<br>
${a.matches.map((m) => `対象 #${m.root} ${h(m.title)}`).join('<br>') || '近接なし'}
<details><summary>${a.count}レス</summary>${a.posts.map((p) => `<p>#${p.id} ${h(p.body)}</p>`).join('')}</details></article>`,
        )
        .join('')}`,
  )
  .join('')}</html>`;
  const json = JSON.stringify({ ...report, mode: label, partial, results }, null, 2);
  const name = mode === 'none' ? 'summary' : 'summary_rerank_' + label + '_' + run.suffix;
  for (const file of ['summary_rerank', name]) {
    await writeFile(output + '/' + file + '.html', html);
    await writeFile(output + '/' + file + '.json', json);
  }
  return results;
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
