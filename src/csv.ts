/** CSV and TSV. Cells are never trimmed or rounded; only the quotes and line endings around them change. */
import { InputError, positionAt } from './errors';
import { decodeString, jsonNumber, MAX_FINDINGS, printJson, scalar, type Finding, type JsonNode } from './json';

const delimiters = [',', '\t', ';', '|'] as const;
type Delimiter = (typeof delimiters)[number];

/** `quoted` cells are always text, even when they look like a number. */
type Cell = { text: string; quoted: boolean };
type Row = { cells: Cell[]; line: number };
export type Table = { header: Cell[]; rows: Row[]; delimiter: Delimiter; uneven: number[];
  /** The "sep=;" line that tells Excel the delimiter, with its line break. */
  directive: string;
};

/** The delimiter that appears most often in the first row, outside quotes. */
function findDelimiter(text: string): Delimiter {
  const counts = new Map<string, number>();
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (char === '\n') { if (counts.size) break; } else if (delimiters.includes(char as Delimiter)) counts.set(char, (counts.get(char) ?? 0) + 1);
  }
  return delimiters.reduce((best, item) => ((counts.get(item) ?? 0) > (counts.get(best) ?? 0) ? item : best));
}

/** Expects "\n" line endings. Blank lines are skipped, as most CSV readers do. */
export function parseCsv(text: string): Table {
  const directive = /^sep=([,\t;|])(?:\n|$)/.exec(text);
  const delimiter = directive ? directive[1] as Delimiter : findDelimiter(text);
  // Many files have a space between the delimiter and the opening quote.
  const spacedQuote = new RegExp(`[ ]+(?="(?:[^"]|"")*"[ ]*(?:${delimiter === '|' ? '\\|' : delimiter}|\\n|$))`, 'y');
  const rows: Row[] = [];
  let pos = directive ? directive[0].length : 0;
  let line = directive ? 2 : 1;
  while (pos < text.length) {
    if (text[pos] === '\n') { pos++; line++; continue; }
    const row: Row = { cells: [], line };
    for (;;) {
      spacedQuote.lastIndex = pos;
      if (text[pos] === ' ') pos += spacedQuote.exec(text)?.[0].length ?? 0;
      if (text[pos] === '"') {
        const start = pos;
        for (;;) {
          pos = text.indexOf('"', pos + 1);
          if (pos === -1) {
            const at = positionAt(text, start);
            throw new InputError('This quoted value is not closed', at.line, at.column);
          }
          if (text[pos + 1] !== '"') break;
          pos++;
        }
        const raw = text.slice(start + 1, pos++);
        while (text[pos] === ' ') pos++;
        if (pos < text.length && text[pos] !== delimiter && text[pos] !== '\n') {
          const at = positionAt(text, pos);
          throw new InputError('Only a delimiter can follow a closing quote. Write a quote inside a value twice', at.line, at.column);
        }
        for (let next = raw.indexOf('\n'); next !== -1; next = raw.indexOf('\n', next + 1)) line++;
        row.cells.push({ text: raw.replaceAll('""', '"'), quoted: true });
      } else {
        const start = pos;
        while (pos < text.length && text[pos] !== delimiter && text[pos] !== '\n') pos++;
        row.cells.push({ text: text.slice(start, pos), quoted: false });
      }
      if (text[pos] !== delimiter) break;
      pos++;
    }
    rows.push(row);
  }
  const header = rows.shift()?.cells ?? [];
  const uneven = rows.filter((row) => row.cells.length !== header.length).slice(0, MAX_FINDINGS).map((row) => row.line);
  return { header, rows, delimiter, uneven, directive: directive ? `sep=${delimiter}\n` : '' };
}

const quote = (value: string, delimiter: string) =>
  (value.includes(delimiter) || /["\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
// CSV readers skip blank lines, so a row that would be blank is written as one quoted empty cell.
const writeRow = (cells: string[], delimiter: string) => cells.map((value) => quote(value, delimiter)).join(delimiter) || '""';

/** Keeps the quotes that say an empty value, a number or a boolean is text. */
export function printCsv({ header, rows, delimiter, directive }: Table): string {
  const write = (cells: Cell[]) => cells.map(({ text, quoted }) =>
    (quoted && /^(?:[-+]?[\d.]+(?:e[-+]?\d+)?|true|false|)$/i.test(text) ? `"${text}"` : quote(text, delimiter))).join(delimiter) || '""';
  return directive + [header, ...rows.map((row) => row.cells)].map(write).join('\n');
}

/** Cells without a column name, in the header or beyond it, are named after their position. */
const columnName = (header: Cell[], index: number) => header[index]?.text || `column ${index + 1}`;

export function csvToJson({ header, rows }: Table): { root: JsonNode; duplicates: Finding[] } {
  const duplicates: Finding[] = [];
  const names = header.map((_, index) => columnName(header, index));
  names.forEach((name, index) => {
    if (names.indexOf(name) !== index && duplicates.length < MAX_FINDINGS) duplicates.push({ key: name, line: 1 });
  });
  const value = ({ text, quoted }: Cell): JsonNode => {
    if (!quoted) {
      if (text === '') return scalar('null', 'null');
      if (text === 'true' || text === 'false') return scalar('boolean', text);
      if (jsonNumber.test(text)) return scalar('number', text);
    }
    return scalar('string', JSON.stringify(text));
  };
  const root = scalar('array', '');
  for (const { cells } of rows) {
    const record: JsonNode = { ...scalar('object', ''), parent: root, index: root.children.length };
    for (let index = 0; index < Math.max(header.length, cells.length); index++) {
      const child = value(cells[index] ?? { text: '', quoted: false });
      record.children.push({ ...child, parent: record, index, key: JSON.stringify(names[index] ?? columnName(header, index)) });
    }
    root.children.push(record);
  }
  return { root, duplicates };
}

/** Korean, Chinese, Japanese and emoji take two columns in a fixed-width font. */
export const displayWidth = (text: string) => {
  if (/^[\x20-\x7e]*$/.test(text)) return text.length;
  let width = 0;
  for (const char of text) width += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u.test(char) ? 2 : 1;
  return width;
};
/** One very long cell should not add as much padding to every other row. */
const MAX_PADDING = 60;

export function csvToMarkdown({ header, rows }: Table): string {
  const columns = rows.reduce((most, row) => Math.max(most, row.cells.length), header.length);
  const escape = (cell?: Cell) => (cell?.text ?? '').trim().replace(/[\\|]/g, '\\$&').replace(/\s*\n\s*/g, '<br>');
  const lines = [header, ...rows.map((row) => row.cells)].map((cells) => Array.from({ length: columns }, (_, index) => escape(cells[index])));
  const sizes = lines.map((cells) => cells.map(displayWidth));
  const widths = Array.from({ length: columns }, (_, index) => Math.min(MAX_PADDING, sizes.reduce((most, row) => Math.max(most, row[index]), 3)));
  const print = (cells: string[], row: number) => `| ${cells.map((cell, index) => cell + ' '.repeat(Math.max(0, widths[index] - sizes[row][index]))).join(' | ')} |`;
  const [first, ...others] = lines.map(print);
  return [first, `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`, ...others].join('\n');
}

/** Nested objects become dotted columns; arrays stay in one cell as JSON. */
export function jsonToCsv(root: JsonNode): string {
  const records = root.type === 'array' ? root.children : [root];
  const columns = new Map<string, number>();
  const rows = records.map((record) => {
    const row: string[] = [];
    const used = new Set<string>();
    const stack: { node: JsonNode; path: string }[] = [{ node: record, path: '' }];
    while (stack.length) {
      const { node, path } = stack.pop()!;
      if (node.type === 'object' && node.children.length) {
        for (let i = node.children.length - 1; i >= 0; i--) {
          const child = node.children[i];
          const name = decodeString(child.key!);
          stack.push({ node: child, path: path ? `${path}.${name}` : name });
        }
        continue;
      }
      const column = path || 'value';
      if (used.has(column)) throw new InputError(`Two values would share the CSV column ${JSON.stringify(column)}`);
      used.add(column);
      if (!columns.has(column)) columns.set(column, columns.size);
      row[columns.get(column)!] = node.type === 'string' ? decodeString(node.raw)
        : node.type === 'null' ? ''
          : node.type === 'object' || node.type === 'array' ? printJson(node, { indent: 0 }) : node.raw;
    }
    return row;
  });
  const line = (row: string[]) => writeRow(Array.from({ length: columns.size }, (_, index) => row[index] ?? ''), ',');
  return columns.size ? [writeRow([...columns.keys()], ','), ...rows.map(line)].join('\n') : '';
}

/** True when the lines share a delimiter and a column count and the first one reads like column names. */
export function looksLikeCsv(text: string): boolean {
  if (text.startsWith('|')) return false;
  let table: Table;
  try { table = parseCsv(text); } catch { return false; }
  const { header, rows, delimiter, uneven } = table;
  return rows.length > 0 && uneven.length === 0 && header.length >= (delimiter === '\t' ? 2 : 3)
    // Lines of code can have commas too.
    && header.every(({ text: name }) => name.length > 0 && name.length <= 60 && name === name.trim()
      && !/[{}<>=]/.test(name) && name.split('(').length === name.split(')').length);
}
