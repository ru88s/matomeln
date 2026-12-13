import { setTimeout as sleep } from 'node:timers/promises';

export const ollamaOptions = {
  model: { type: 'string' },
  'keep-alive': { type: 'string', default: '30s' },
  'max-seconds': { type: 'string' },
  'sleep-ms': { type: 'string', default: '0' },
} as const;

type Options = Partial<Record<keyof typeof ollamaOptions, string>>;
type Kind = 'tags' | 'rerank' | 'score' | 'select' | 'edit';
type Call = { thread: string | null; kind: Kind; seconds: number };
const elapsed = (start: number) => (performance.now() - start) / 1000;

export class DeadlineExceeded extends Error {
  constructor() {
    super('--max-seconds に到達。部分結果を保存します');
  }
}

// One sequential CLI run. Retries and post selection share the same deadline.
export class OllamaRun {
  readonly model: string;
  readonly keepAlive: string;
  readonly sleepMs: number;
  readonly started = performance.now();
  private readonly deadline: number;
  private aborted = false;
  private lastEnd = -Infinity;
  private calls: Call[] = [];
  private thread: string | null = null;
  private threadStart = this.started;
  private threadSeconds: Record<string, number> = {};

  constructor(values: Options = {}) {
    this.model = values.model ?? (process.env.OLLAMA_MODEL || 'gemma4:12b');
    this.keepAlive = values['keep-alive'] ?? '30s';
    this.sleepMs = Number(values['sleep-ms'] ?? 0);
    const seconds = Number(values['max-seconds']);
    if (!/^[\w][\w./:-]*$/.test(this.model)) throw Error('--model にモデル名を指定してください');
    if (!/^(?:0|(?:\d+(?:\.\d+)?(?:ms|s|m|h))+)$/.test(this.keepAlive))
      throw Error('--keep-alive は 30s などの期間です');
    if (!Number.isSafeInteger(this.sleepMs) || this.sleepMs < 0 || this.sleepMs > 2147483647)
      throw Error('--sleep-ms は0以上の整数です');
    if (values['max-seconds'] !== undefined && (!Number.isFinite(seconds * 1000) || seconds <= 0))
      throw Error('--max-seconds は正の秒数です');
    this.deadline = values['max-seconds'] === undefined ? Infinity : this.started + seconds * 1000;
  }

  get suffix() {
    return this.model.replace(/[:/]/g, '_');
  }

  inputSignal() {
    const ms = Math.ceil(this.deadline - performance.now());
    if (ms > 2147483647) return undefined;
    const signal = AbortSignal.timeout(Math.max(0, ms));
    signal.addEventListener(
      'abort',
      () => {
        this.aborted = true;
      },
      { once: true },
    );
    return signal;
  }

  get timedOut() {
    return this.aborted || performance.now() >= this.deadline;
  }

  guard() {
    if (this.timedOut) throw new DeadlineExceeded();
  }

  beginThread(number: string) {
    this.thread = number;
    this.threadStart = performance.now();
  }
  endThread() {
    if (this.thread !== null) this.threadSeconds[this.thread] = elapsed(this.threadStart);
    this.thread = null;
  }

  report() {
    return {
      model: this.model,
      keepAlive: this.keepAlive,
      sleepMs: this.sleepMs,
      timedOut: this.timedOut,
      calls: this.calls,
      totalSeconds: elapsed(this.started),
      threadSeconds: this.threadSeconds,
      callSeconds: this.calls.reduce((sum, call) => sum + call.seconds, 0),
    };
  }

  request(kind: Exclude<Kind, 'tags'>, prompt: string, system?: string) {
    return {
      model: this.model,
      system,
      prompt,
      stream: false,
      format: 'json',
      think: false,
      options: {
        temperature: 0,
        seed: 42,
        num_ctx: 4096,
        num_predict: kind === 'score' ? 32 : kind === 'edit' ? 256 : 128,
      },
    };
  }

  private async call(kind: Kind, body?: object) {
    this.guard();
    const wait = this.lastEnd + this.sleepMs - performance.now();
    if (wait > 0) {
      await sleep(Math.ceil(Math.min(wait, this.deadline - performance.now())));
      this.guard();
    }
    const start = performance.now();
    const remaining = this.deadline - start;
    const timeout = body ? 240000 : 5000;
    const signal = AbortSignal.timeout(Math.max(1, Math.ceil(Math.min(timeout, remaining))));
    try {
      const url = (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, '');
      const res = await fetch(url + (body ? '/api/generate' : '/api/tags'), {
        signal,
        ...(body && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, keep_alive: this.keepAlive }),
        }),
      });
      if (!res.ok) throw Error('HTTP ' + res.status);
      const data = (await res.json()) as { response?: string; models?: { name: string }[] };
      this.guard();
      return data;
    } catch (error) {
      if (signal.aborted && remaining <= timeout) this.aborted = true;
      this.guard();
      const message = 'Ollama の OLLAMA_URL と ' + this.model + ' を確認してください';
      if (error instanceof TypeError) throw new TypeError(message);
      if (signal.aborted) throw error;
      throw Error(
        message + (error instanceof Error && error.message.startsWith('HTTP ') ? ' ' + error.message : ''),
      );
    } finally {
      this.lastEnd = performance.now();
      this.calls.push({ thread: this.thread, kind, seconds: elapsed(start) });
    }
  }

  async check() {
    const tags = await this.call('tags');
    if (!tags.models?.some((m) => m.name === this.model || m.name === this.model + ':latest'))
      throw Error('OLLAMA_URL に ' + this.model + ' がありません');
  }

  async generate(kind: Exclude<Kind, 'tags'>, prompt: string, system?: string) {
    const result = await this.call(kind, this.request(kind, prompt, system));
    return result.response ?? '';
  }
}
