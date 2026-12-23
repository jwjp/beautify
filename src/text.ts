/** Browsers limit the height of an element (about 17.8 million pixels in Firefox), so longer lists are cut on screen. */
export const MAX_ROWS = 700_000;

export const indentUnit = (indent: number | 'tab') => (indent === 'tab' ? '\t' : ' '.repeat(indent));

export function countLines(value: string): number {
  if (!value) return 0;
  let lines = 1;
  for (let at = value.indexOf('\n'); at !== -1; at = value.indexOf('\n', at + 1)) lines++;
  return lines;
}

export type Match = { line: number; column: number; length: number };
const MAX_MATCHES = 10_000;

/** Case-insensitive search with 0-based positions; stops after 10,000 matches. */
export function findMatches(value: string, query: string): Match[] {
  const found: Match[] = [];
  if (!query) return found;
  const text = value.toLowerCase();
  const needle = query.toLowerCase();
  let line = 0;
  let lineStart = 0;
  for (let at = text.indexOf(needle); at !== -1 && found.length < MAX_MATCHES; at = text.indexOf(needle, at + needle.length)) {
    for (let next = text.indexOf('\n', lineStart); next !== -1 && next < at; next = text.indexOf('\n', lineStart)) {
      line++;
      lineStart = next + 1;
    }
    found.push({ line, column: at - lineStart, length: needle.length });
  }
  return found;
}

export function formatBytes(value: string): string {
  const bytes = new TextEncoder().encode(value).length;
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
