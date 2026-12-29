/** Browsers limit the height of an element (about 17.8 million pixels in Firefox), so longer lists are cut on screen. */
export const MAX_ROWS = 700_000;

export const indentUnit = (indent: number | 'tab') => (indent === 'tab' ? '\t' : ' '.repeat(indent));

export function countLines(value: string): number {
  if (!value) return 0;
  let lines = 1;
  for (let at = value.indexOf('\n'); at !== -1; at = value.indexOf('\n', at + 1)) lines++;
  return lines;
}

/** Such as "1 line" and "2 lines". Korean nouns do not change. */
export const counted = (count: number, noun: string) => `${count} ${count === 1 ? noun.replace(/s$/i, '') : noun}`;

export type Match = { line: number; column: number; length: number };
const MAX_MATCHES = 10_000;

const ignoringCase = (query: string) => new RegExp(query.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), 'giu');

/** Case-insensitive search with 0-based positions; stops after 10,000 matches. */
export function findMatches(value: string, query: string): Match[] {
  const found: Match[] = [];
  if (!query) return found;
  let line = 0;
  let lineStart = 0;
  // Changing the case of the whole text first would shift positions, because some letters become longer.
  for (const { 0: match, index: at } of value.matchAll(ignoringCase(query))) {
    if (found.length === MAX_MATCHES) break;
    for (let next = value.indexOf('\n', lineStart); next !== -1 && next < at; next = value.indexOf('\n', lineStart)) {
      line++;
      lineStart = next + 1;
    }
    found.push({ line, column: at - lineStart, length: match.length });
  }
  return found;
}

export function formatBytes(value: string): string {
  const bytes = new TextEncoder().encode(value).length;
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
