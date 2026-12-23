import { InputError } from './errors';
import type { OutputFormat } from './formats';
import type { FormatRequest, FormatResult } from './formatter';
import type { DiffResult, DiffSide } from './lineDiff';

export type Task =
  | { kind: 'format'; request: FormatRequest }
  | { kind: 'highlight'; text: string; format: OutputFormat }
  | { kind: 'diff'; left: DiffSide; right: DiffSide; ignoreKeyOrder: boolean };

export type WorkerReply =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: { message: string; line?: number; column?: number } };

/** The task was replaced or cancelled; callers should ignore the result. */
export class CancelledError extends Error {}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

class Lane {
  private worker: Worker | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;

  run(task: Task): Promise<unknown> {
    const worker = (this.worker ??= this.start());
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ id, task });
    });
  }

  /** Stops running work immediately. An idle worker is kept so its engines stay loaded. */
  cancel() {
    if (this.pending.size) this.stop(new CancelledError());
  }

  private stop(error: Error) {
    this.worker?.terminate();
    this.worker = null;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const { reject } of waiting) reject(error);
  }

  private start(): Worker {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      const entry = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.ok) entry?.resolve(data.value);
      else entry?.reject(new InputError(data.error.message, data.error.line, data.error.column));
    };
    worker.onerror = () => this.stop(new InputError('The formatter stopped or could not be loaded. Reload the page and try again.'));
    return worker;
  }
}

const formatLane = new Lane();
const diffLane = new Lane();
const highlightLane = new Lane();

export function runFormat(request: FormatRequest): Promise<FormatResult> {
  formatLane.cancel();
  return formatLane.run({ kind: 'format', request }) as Promise<FormatResult>;
}

export function cancelFormat() {
  formatLane.cancel();
}

export function runDiff(left: DiffSide, right: DiffSide, ignoreKeyOrder: boolean): Promise<DiffResult> {
  diffLane.cancel();
  return diffLane.run({ kind: 'diff', left, right, ignoreKeyOrder }) as Promise<DiffResult>;
}

export function runHighlight(text: string, format: OutputFormat): Promise<string[] | null> {
  return highlightLane.run({ kind: 'highlight', text, format }) as Promise<string[] | null>;
}
