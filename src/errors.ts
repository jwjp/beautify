/** An input problem, with a 1-based position when the engine reports one. */
export class InputError extends Error {
  readonly line?: number;
  readonly column?: number;

  constructor(message: string, line?: number, column?: number) {
    super(message);
    this.name = 'InputError';
    this.line = line;
    this.column = column;
  }
}

export function positionAt(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let start = 0;
  for (let next = text.indexOf('\n'); next !== -1 && next < offset; next = text.indexOf('\n', start)) {
    line++;
    start = next + 1;
  }
  return { line, column: offset - start + 1 };
}

/** Turns the different error shapes of the formatting engines into an InputError. */
export function toInputError(error: unknown): InputError {
  if (error instanceof InputError) return error;
  if (!(error instanceof Error)) return new InputError(String(error));
  const loc = (error as { loc?: { start?: { line?: number; column?: number } } }).loc?.start;
  const message = error.message.split('\n')[0]
    .replace(/\s*\(\d+:\d+\)\s*$/, '').replace(/ at line \d+ column \d+\.?/, '').trim().slice(0, 300);
  if (loc?.line) return new InputError(message, loc.line, loc.column);
  const match = /\bline (\d+) column (\d+)/.exec(error.message);
  return match ? new InputError(message, Number(match[1]), Number(match[2])) : new InputError(message);
}
