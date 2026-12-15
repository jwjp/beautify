/** Browsers limit the height of an element (about 17.8 million pixels in Firefox), so longer lists are cut on screen. */
export const MAX_ROWS = 700_000;

export function countLines(value: string): number {
  if (!value) return 0;
  let lines = 1;
  for (let at = value.indexOf('\n'); at !== -1; at = value.indexOf('\n', at + 1)) lines++;
  return lines;
}

export function formatBytes(value: string): string {
  const bytes = new TextEncoder().encode(value).length;
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
