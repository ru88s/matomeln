import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { main as evaluate } from './topic-extract-eval';
import { OllamaRun, DeadlineExceeded, ollamaOptions } from './topic-extract-ollama';
import { scoreTopics, rerank, selectPosts } from './topic-extract-rerank';
import { edit, main as trial } from './topic-extract-trial';

const candidate = {
  root: 1,
  direct: 1,
  score: 5,
  depth: 1,
  density: 1,
  laughterRate: 0,
  nearby: 0,
  posts: [
    { id: 1, body: '起点' },
    { id: 2, body: '>>1 反応' },
  ],
};

test('モデルはCLI、環境変数、既定値の順。時間引数を検証', (t) => {
  const previous = process.env.OLLAMA_MODEL;
  t.after(() => {
    if (previous === undefined) delete process.env.OLLAMA_MODEL;
    else process.env.OLLAMA_MODEL = previous;
  });
  delete process.env.OLLAMA_MODEL;
  assert.equal(new OllamaRun().model, 'gemma4:12b');
  assert.equal(new OllamaRun().keepAlive, '30s');
  process.env.OLLAMA_MODEL = 'qwen3:8b';
  assert.equal(new OllamaRun().model, 'qwen3:8b');
  const { values } = parseArgs({
    options: ollamaOptions,
    args: ['--model', 'qwen3:14b', '--keep-alive=10s', '--sleep-ms', '100'],
  });
  const run = new OllamaRun(values);
  assert.equal(run.model, 'qwen3:14b');
  assert.equal(run.keepAlive, '10s');
  assert.equal(run.sleepMs, 100);
  assert.throws(() => new OllamaRun({ 'max-seconds': '-1' }), /max-seconds/);
  assert.throws(() => new OllamaRun({ 'sleep-ms': '1.5' }), /sleep-ms/);
  assert.throws(() => new OllamaRun({ 'keep-alive': 'forever' }), /keep-alive/);
});

test('モデル間の点数は分離。採点・再ランク・選別・編集に同一の軽量設定を渡す', async (t) => {
  const dir = await mkdtemp(tmpdir() + '/topic-model-');
  t.after(() => rm(dir, { recursive: true }));
  const models: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    models.push(body.model);
    assert.equal(body.think, false);
    assert.equal(body.keep_alive, '20s');
    assert.equal(body.options.temperature, 0);
    assert.equal(body.options.num_ctx, 4096);
    assert.ok(body.options.num_predict <= 256);
    return Response.json({
      response: JSON.stringify({ score: 8, roots: [1], ids: [1, 2], title: '【雑談】反応', summary: '例' }),
    });
  });
  for (const model of ['qwen3:14b', 'qwen3:8b']) {
    const run = new OllamaRun({ model, 'keep-alive': '20s' });
    run.beginThread('10641');
    assert.equal((await scoreTopics([candidate], 0.25, dir, run)).decision.hits, 0);
    assert.equal((await scoreTopics([candidate], 0.5, dir, run)).decision.hits, 1);
    await rerank([candidate], 'blend', run);
    await rerank([candidate], 'gemma', run);
    await selectPosts(candidate, run);
    await edit('スレ', candidate.posts, 'vtuber', run);
    run.endThread();
    assert.deepEqual(models.splice(0), Array(5).fill(model));
    const report = run.report();
    assert.equal(report.calls.length, 5);
    assert.ok(report.totalSeconds >= report.threadSeconds['10641']);
    assert.ok(report.threadSeconds['10641'] >= report.callSeconds);
  }
});

test('上限が呼び出し間の待ち時間より短ければ次の生成をしない', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ response: '{}' });
  });
  const run = new OllamaRun({ 'sleep-ms': '1000', 'max-seconds': '0.05' });
  await run.generate('score', '1');
  await assert.rejects(run.generate('score', '2'), DeadlineExceeded);
  assert.equal(calls, 1);
  assert.equal(run.report().timedOut, true);
});

test('タグ取得中の上限でfetchを中断。比較結果が空でも保存する', async (t) => {
  const dir = await mkdtemp(tmpdir() + '/topic-tags-');
  t.after(() => rm(dir, { recursive: true }));
  t.mock.method(console, 'table', () => {});
  t.mock.method(console, 'warn', () => {});
  let aborted = false;
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const signal = init.signal!;
    signal.addEventListener('abort', () => {
      aborted = true;
    });
    await delay(5000, undefined, { signal });
    throw Error('取得を中断できませんでした');
  });
  await evaluate(['--model', 'qwen3:14b', '--rerank=blend', '--max-seconds', '0.2'], dir);
  const report = JSON.parse(await readFile(dir + '/summary_rerank_blend_qwen3_14b.json', 'utf8'));
  assert.ok(aborted);
  assert.ok(report.timedOut);
  assert.deepEqual(report.results, []);
  assert.equal(report.calls[0].kind, 'tags');
});

test('採点中の上限で完了済みの比較結果と部分点数を保存する', async (t) => {
  const dir = await mkdtemp(tmpdir() + '/topic-timeout-');
  t.after(() => rm(dir, { recursive: true }));
  t.mock.method(console, 'table', () => {});
  t.mock.method(console, 'warn', () => {});
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'qwen3:14b' }] });
    now += 600;
    return Response.json({ response: '{"score":8}' });
  });
  await evaluate(
    ['--model', 'qwen3:14b', '--rerank=score', '--score-weight=0.25', '--max-seconds', '1'],
    dir,
  );
  const path = dir + '/summary_rerank_score_0.25_qwen3_14b';
  const report = JSON.parse(await readFile(path + '.json', 'utf8'));
  assert.ok(report.timedOut);
  assert.equal(report.results[0].metrics.方式, 'none');
  assert.equal(report.partial.number, '10641');
  assert.deepEqual(Object.values(report.partial.scores), [8]);
  assert.equal(report.calls[1].kind, 'score');
  assert.equal(report.calls[1].seconds, 0.6);
  assert.match(await readFile(path + '.html', 'utf8'), /時間上限/);
});

test('trialはDAT取得中も全体の上限で止まり、空の部分結果を保存する', async (t) => {
  const dir = await mkdtemp(tmpdir() + '/topic-trial-');
  t.after(() => rm(dir, { recursive: true }));
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    await delay(5000, undefined, { signal: init.signal! });
    throw Error('取得を中断できませんでした');
  });
  await trial(['vyoutuber2', '1796469856', '--model', 'qwen3:8b', '--max-seconds', '0.05'], dir);
  const report = JSON.parse(await readFile(dir + '/trial_qwen3_8b.json', 'utf8'));
  assert.equal(report.timedOut, true);
  assert.deepEqual(report.articles, []);
  assert.deepEqual(report.calls, []);
});
