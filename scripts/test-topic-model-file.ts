import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { DEFAULT_MODEL_FILE, loadTopicModel, resolveModelFile } from './topic-model-file';

test('モデルファイルはCLI、環境変数、既定値の順で解決する', async (t) => {
  const previous = process.env.TOPIC_MODEL_FILE;
  t.after(() => {
    if (previous === undefined) delete process.env.TOPIC_MODEL_FILE;
    else process.env.TOPIC_MODEL_FILE = previous;
  });
  const dir = await mkdtemp(tmpdir() + '/topic-model-file-');
  t.after(() => rm(dir, { recursive: true }));
  const file = dir + '/custom.json';
  await writeFile(file, JSON.stringify({ agency: 1.25, breadth: -0.5 }));

  delete process.env.TOPIC_MODEL_FILE;
  assert.equal(resolveModelFile(), DEFAULT_MODEL_FILE);
  assert.equal(DEFAULT_MODEL_FILE, 'lib/topic-model-30.json');
  process.env.TOPIC_MODEL_FILE = file;
  assert.equal(resolveModelFile(), file);
  assert.equal(resolveModelFile('cli.json'), 'cli.json');
  assert.deepEqual(await loadTopicModel(file), { agency: 1.25, breadth: -0.5 });
});
