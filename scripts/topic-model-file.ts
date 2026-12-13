import { readFile } from 'node:fs/promises';
import type { Model } from '../lib/topic-extract';

/** Default ranking weights for this branch. */
export const DEFAULT_MODEL_FILE = 'lib/topic-model-30.json';

/** Resolve CLI > environment > branch default without printing the environment value. */
export function resolveModelFile(cliValue?: string) {
  if (cliValue !== undefined) {
    if (!cliValue.trim()) throw Error('--model-file は空にできません');
    return cliValue;
  }
  const envValue = process.env.TOPIC_MODEL_FILE;
  return envValue?.trim() ? envValue : DEFAULT_MODEL_FILE;
}

function parseModel(raw: string, file: string): Model {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Error(`モデルファイルのJSONが不正です: ${file}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw Error(`モデルファイルは重みのオブジェクトである必要があります: ${file}`);
  const entries = Object.entries(parsed);
  if (!entries.length || !entries.every(([, value]) => typeof value === 'number' && Number.isFinite(value)))
    throw Error(`モデルファイルに有限数でない重みがあります: ${file}`);
  return Object.fromEntries(entries) as Model;
}

export async function loadTopicModel(file = resolveModelFile()) {
  return parseModel(await readFile(file, 'utf8'), file);
}
