import { diffArrays } from 'diff';
import { InputError } from './errors';
import { parseJson, parseJsonLines, printJson } from './json';

/** Line numbers are 0-based; -1 means the side has no matching line. */
export type DiffRow = { type: 'same' | 'changed' | 'added' | 'removed'; left: number; right: number };
export type DiffResult = { rows: DiffRow[]; left: string[]; right: string[]; changes: number };

/** `lines` marks JSON Lines, which is not a single JSON document. */
export type DiffSide = { value: string; lines?: boolean };

const sorted = ({ value, lines }: DiffSide) =>
  printJson((lines ? parseJsonLines(value) : parseJson(value, { relaxed: true })).root, { indent: 2, sortKeys: true });

export function diffTexts(a: DiffSide, b: DiffSide, ignoreKeyOrder: boolean): DiffResult {
  const left = (ignoreKeyOrder ? sorted(a) : a.value).split('\n');
  const right = (ignoreKeyOrder ? sorted(b) : b.value).split('\n');
  const parts = diffArrays(left, right, { timeout: 8000 });
  if (!parts) throw new InputError('These results are too different to compare.');
  const rows: DiffRow[] = [];
  let l = 0;
  let r = 0;
  let changes = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part.added && !part.removed) {
      for (let n = 0; n < part.value.length; n++) rows.push({ type: 'same', left: l++, right: r++ });
      continue;
    }
    changes++;
    // A removed block followed by an added one (or the reverse) is shown as one changed block.
    const next = parts[i + 1];
    const block = next && (part.removed ? next.added : next.removed) ? [part, next] : [part];
    i += block.length - 1;
    const removed = block.find((item) => item.removed)?.value.length ?? 0;
    const added = block.find((item) => item.added)?.value.length ?? 0;
    for (let n = 0; n < Math.max(removed, added); n++) {
      const hasLeft = n < removed;
      const hasRight = n < added;
      rows.push({
        type: hasLeft && hasRight ? 'changed' : hasLeft ? 'removed' : 'added',
        left: hasLeft ? l++ : -1, right: hasRight ? r++ : -1,
      });
    }
  }
  return { rows, left, right, changes };
}
