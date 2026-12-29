/**
 * Lossless JSON support. Numbers, strings, key order and duplicate keys are kept exactly as written;
 * only the whitespace between tokens changes. JSON.parse/stringify cannot guarantee that.
 * Parsing and printing are iterative, so deeply nested input does not overflow the stack.
 */
import { InputError, positionAt } from './errors';
import { indentUnit } from './text';

export type JsonNode = {
  type: 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
  /** Source text of a scalar; empty for objects and arrays. */
  raw: string;
  /** Source text of the key, including quotes, when the parent is an object. */
  key: string | null;
  index: number;
  parent: JsonNode | null;
  children: JsonNode[];
};

/** Something worth a warning, with the 1-based line where it was found. */
export type Finding = { key: string; line: number };
export type ParsedJson = { root: JsonNode; duplicates: Finding[] };

/** Text that is a number in JSON as it stands. */
export const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
/** A node without a parent. Objects and arrays have an empty `raw`. */
export const scalar = (type: JsonNode['type'], raw: string): JsonNode => ({ type, raw, key: null, index: 0, parent: null, children: [] });

const NO_CHILDREN: JsonNode[] = [];
const MAX_DEPTH = 2000;
export const MAX_FINDINGS = 5;
const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const literals = [['true', 'boolean'], ['false', 'boolean'], ['null', 'null']] as const;

/** `relaxed` also accepts comments and trailing commas (JSONC). */
export function parseJson(text: string, { relaxed = false } = {}): ParsedJson {
  let pos = 0;
  const duplicates: Finding[] = [];

  function fail(message: string, offset = pos): never {
    const { line, column } = positionAt(text, offset);
    throw new InputError(message, line, column);
  }

  function unexpected(expected: string): never {
    if (pos >= text.length) fail(`Unexpected end of input, expected ${expected}`);
    fail(`Unexpected ${JSON.stringify(String.fromCodePoint(text.codePointAt(pos)!))}, expected ${expected}`);
  }

  function skip() {
    for (;;) {
      const code = text.charCodeAt(pos);
      if (code === 32 || code === 10 || code === 13 || code === 9) { pos++; continue; }
      if (relaxed && code === 47) {
        const next = text[pos + 1];
        if (next === '/') {
          const end = text.indexOf('\n', pos);
          pos = end === -1 ? text.length : end;
          continue;
        }
        if (next === '*') {
          const end = text.indexOf('*/', pos + 2);
          if (end === -1) fail('Unterminated comment');
          pos = end + 2;
          continue;
        }
      }
      return;
    }
  }

  function readString(): string {
    const start = pos++;
    for (;;) {
      const code = text.charCodeAt(pos);
      if (code === 34) return text.slice(start, ++pos);
      if (Number.isNaN(code)) fail('Unterminated string', start);
      if (code < 32) fail('Unescaped control character in string');
      if (code === 92) {
        const escape = text[pos + 1];
        if (escape === 'u') {
          if (!/^[\da-fA-F]{4}$/.test(text.slice(pos + 2, pos + 6))) fail('Invalid unicode escape');
          pos += 6;
        } else {
          if (!escape || !'"\\/bfnrt'.includes(escape)) fail('Invalid escape sequence');
          pos += 2;
        }
      } else pos++;
    }
  }

  function readNode(parent: JsonNode | null, key: string | null): JsonNode {
    const make = (type: JsonNode['type'], raw: string, children = NO_CHILDREN): JsonNode =>
      ({ type, raw, key, index: parent?.children.length ?? 0, parent, children });
    const char = text[pos];
    if (char === '{' || char === '[') {
      pos++;
      return make(char === '{' ? 'object' : 'array', '', []);
    }
    if (char === '"') return make('string', readString());
    for (const [word, type] of literals) {
      if (text.startsWith(word, pos)) {
        pos += word.length;
        return make(type, word);
      }
    }
    numberPattern.lastIndex = pos;
    const match = numberPattern.exec(text);
    if (!match) unexpected('a value');
    pos += match![0].length;
    return make('number', match![0]);
  }

  skip();
  const root = readNode(null, null);
  const stack: { node: JsonNode; keys: Set<string> | null }[] = [];
  const open = (node: JsonNode) => {
    if (node.type !== 'object' && node.type !== 'array') return;
    if (stack.length >= MAX_DEPTH) fail(`Nesting deeper than ${MAX_DEPTH} levels is not supported`);
    stack.push({ node, keys: node.type === 'object' ? new Set() : null });
  };
  open(root);

  while (stack.length) {
    const { node, keys } = stack[stack.length - 1];
    const close = node.type === 'object' ? '}' : ']';
    skip();
    if (node.children.length > 0 && text[pos] !== close) {
      if (text[pos] !== ',') unexpected(`"," or "${close}"`);
      pos++;
      skip();
      if (text[pos] === close && !relaxed) fail('Trailing comma is not allowed');
    }
    if (text[pos] === close) {
      pos++;
      stack.pop();
      continue;
    }
    let key: string | null = null;
    if (keys) {
      if (text[pos] !== '"') unexpected('a quoted key');
      const start = pos;
      key = readString();
      const name = decodeString(key);
      if (keys.has(name)) {
        if (duplicates.length < MAX_FINDINGS) duplicates.push({ key: name, line: positionAt(text, start).line });
      } else keys.add(name);
      skip();
      if (text[pos] !== ':') unexpected('":"');
      pos++;
      skip();
    }
    const child = readNode(node, key);
    node.children.push(child);
    open(child);
  }

  skip();
  if (pos < text.length) unexpected('end of input');
  return { root, duplicates };
}

/** Decodes a raw JSON string token. */
export function decodeString(raw: string): string {
  return raw.includes('\\') ? JSON.parse(raw) as string : raw.slice(1, -1);
}

function sortedChildren(node: JsonNode): JsonNode[] {
  return node.children
    .map((child) => ({ child, name: decodeString(child.key!) }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((entry) => entry.child);
}

/** An indent of 0 prints everything on one line. */
export function printJson(root: JsonNode, { indent = 2, sortKeys = false }: { indent?: number | 'tab'; sortKeys?: boolean } = {}): string {
  const parts: string[] = [];
  const unit = indentUnit(indent);
  const colon = indent ? ': ' : ':';
  const breaks: string[] = [];
  const lineBreak = (depth: number) => (indent ? (breaks[depth] ??= `\n${unit.repeat(depth)}`) : '');
  const stack: { children: JsonNode[]; next: number; close: string }[] = [];

  const print = (node: JsonNode) => {
    if (node.type !== 'object' && node.type !== 'array') { parts.push(node.raw); return; }
    const [start, close] = node.type === 'object' ? ['{', '}'] : ['[', ']'];
    parts.push(start);
    if (node.children.length === 0) { parts.push(close); return; }
    stack.push({ children: sortKeys && node.type === 'object' ? sortedChildren(node) : node.children, next: 0, close });
  };

  print(root);
  while (stack.length) {
    const frame = stack[stack.length - 1];
    if (frame.next === frame.children.length) {
      stack.pop();
      parts.push(lineBreak(stack.length), frame.close);
      continue;
    }
    if (frame.next > 0) parts.push(',');
    parts.push(lineBreak(stack.length));
    const child = frame.children[frame.next++];
    if (child.key !== null) parts.push(child.key, colon);
    print(child);
  }
  return parts.join('');
}

/** Path such as $.users[0]["first name"]. */
export function jsonPath(node: JsonNode): string {
  const segments: string[] = [];
  for (let current: JsonNode | null = node; current?.parent; current = current.parent) {
    if (current.key === null) segments.push(`[${current.index}]`);
    else {
      const name = decodeString(current.key);
      segments.push(/^[A-Za-z_$][\w$]*$/.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`);
    }
  }
  return `$${segments.reverse().join('')}`;
}

/** Reads JSON Lines into one array node, keeping line numbers in errors. */
export function parseJsonLines(text: string): ParsedJson {
  const root = scalar('array', '');
  const duplicates: Finding[] = [];
  text.split('\n').forEach((line, index) => {
    if (!line.trim()) return;
    try {
      const parsed = parseJson(line);
      parsed.root.parent = root;
      parsed.root.index = root.children.length;
      root.children.push(parsed.root);
      for (const item of parsed.duplicates) {
        if (duplicates.length < MAX_FINDINGS) duplicates.push({ key: item.key, line: index + 1 });
      }
    } catch (error) {
      if (error instanceof InputError) throw new InputError(error.message, index + 1, error.column);
      throw error;
    }
  });
  return { root, duplicates };
}
