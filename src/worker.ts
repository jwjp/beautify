import { toInputError } from './errors';
import { formatSource } from './formatter';
import { highlightLines } from './highlight';
import { diffTexts } from './lineDiff';
import type { Task, WorkerReply } from './tasks';

async function handle(task: Task): Promise<unknown> {
  switch (task.kind) {
    case 'format': return formatSource(task.request);
    case 'highlight': return highlightLines(task.text, task.format);
    case 'diff': return diffTexts(task.left, task.right, task.ignoreKeyOrder);
  }
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; task: Task }>) => {
  let reply: WorkerReply;
  try {
    reply = { id: data.id, ok: true, value: await handle(data.task) };
  } catch (error) {
    const { message, line, column } = toInputError(error);
    reply = { id: data.id, ok: false, error: { message, line, column } };
  }
  self.postMessage(reply);
};
