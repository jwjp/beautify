import { LineCounter, isAlias, isMap, isScalar, isSeq, parseAllDocuments, visit, type Alias, type Document, type Node } from 'yaml';
import { InputError } from './errors';
import { decodeString, MAX_FINDINGS, printJson, type Finding, type JsonNode } from './json';

const MAX_YAML_NODES = 1_000_000;
const MAX_YAML_DEPTH = 1000;
/** YAML readers reject a longer key unless it is marked with "?". */
const MAX_YAML_KEY = 1024;
const jsonNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const plainYaml = /^[\p{L}_](?:[\p{L}\p{N}_ ./-]*[\p{L}\p{N}_/-])?$/u;
const reservedYaml = /^(?:true|false|null|yes|no|on|off|y|n)$/i;

function yamlString(value: string): string {
  if (plainYaml.test(value) && !reservedYaml.test(value)) return value;
  // A JSON string literal is also a valid double-quoted YAML scalar, but some readers take these characters for line breaks or reject them.
  return JSON.stringify(value).replace(/[\u007f-\u009f\u2028\u2029\ufeff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function jsonToYaml(root: JsonNode, indent: number): string {
  const lines: string[] = [];
  const inline = (node: JsonNode): string | null => {
    if (node.type === 'string') return yamlString(decodeString(node.raw));
    if (node.type === 'object') return node.children.length ? null : '{}';
    if (node.type === 'array') return node.children.length ? null : '[]';
    return node.raw;
  };
  // `lead` is the text already placed on the first line of this node, such as "- ".
  const write = (node: JsonNode, depth: number, lead: string) => {
    const pad = ' '.repeat(indent * depth);
    const names = new Set<string>();
    node.children.forEach((child, position) => {
      const start = position === 0 && lead ? lead : pad;
      const value = inline(child);
      if (child.key === null) {
        const marker = `${start}-${' '.repeat(indent - 1)}`;
        if (value !== null) lines.push(marker + value);
        else write(child, depth + 1, marker);
        return;
      }
      const name = decodeString(child.key);
      if (names.has(name)) throw new InputError(`YAML does not allow the duplicate key ${JSON.stringify(name)}`);
      names.add(name);
      let head = start + yamlString(name);
      if (head.length > MAX_YAML_KEY) {
        lines.push(`${start}? ${yamlString(name)}`);
        head = pad;
      }
      if (value !== null) lines.push(`${head}: ${value}`);
      else {
        lines.push(`${head}:`);
        write(child, depth + 1, '');
      }
    });
  };
  const single = inline(root);
  if (single !== null) return single;
  write(root, 0, '');
  return lines.join('\n');
}

/** Finds the target of every alias in one pass. `alias.resolve()` searches the whole document each time. */
function aliasTargets(doc: Document): Map<Alias, Node> {
  const anchors = new Map<string, Node>();
  const targets = new Map<Alias, Node>();
  visit(doc, (_, node) => {
    if (isAlias(node)) {
      const target = anchors.get(node.source);
      if (target) targets.set(node, target);
    } else if ((isScalar(node) || isMap(node) || isSeq(node)) && node.anchor) anchors.set(node.anchor, node);
  });
  return targets;
}

const scalar = (type: JsonNode['type'], raw: string): JsonNode => ({ type, raw, key: null, index: 0, parent: null, children: [] });

/** Copies only the top node so that a value reused through an alias can have several parents. */
function attach(parent: JsonNode, child: JsonNode, key: string | null) {
  parent.children.push({ ...child, parent, index: parent.children.length, key });
}

export function yamlToJson(source: string): { root: JsonNode; droppedTags: Finding[] } {
  const lineCounter = new LineCounter();
  const documents = parseAllDocuments(source, { intAsBigInt: true, lineCounter });
  // Nothing but comments.
  if (!documents.length) return { root: scalar('null', 'null'), droppedTags: [] };
  let budget = MAX_YAML_NODES;
  const droppedTags: Finding[] = [];

  // Standard tags only state the type, which JSON shows by itself. Others, such as !Ref, carry meaning.
  function noteTag(node: unknown) {
    const { tag, range } = node as Node & { tag?: string };
    if (!tag || tag === '!' || tag.startsWith('tag:yaml.org,2002:') || droppedTags.length >= MAX_FINDINGS) return;
    const line = range ? lineCounter.linePos(range[0]).line : 1;
    if (!droppedTags.some((item) => item.key === tag && item.line === line)) droppedTags.push({ key: tag, line });
  }

  function fail(message: string, node: unknown): never {
    const range = (node as Node | null)?.range;
    const position = range ? lineCounter.linePos(range[0]) : undefined;
    throw new InputError(message, position?.line, position?.col);
  }

  const keyName = (targets: Map<Alias, Node>, key: unknown): string => {
    const node = isAlias(key) ? targets.get(key) : key;
    if (!isScalar(node)) fail('Only simple keys can be converted to JSON', key);
    return typeof node.value === 'string' ? node.value : node.source ?? String(node.value);
  };

  const convert = (targets: Map<Alias, Node>, input: unknown, depth: number): JsonNode => {
    if (--budget < 0 || depth > MAX_YAML_DEPTH) fail('This document is too large or refers to itself', input);
    const node = isAlias(input) ? targets.get(input) : input;
    if (node) noteTag(node);
    if (isMap(node)) {
      const entries = new Map<string, JsonNode>();
      const merged = new Map<string, JsonNode>();
      for (const pair of node.items) {
        const name = keyName(targets, pair.key);
        if (name === '<<' && isScalar(pair.key) && pair.key.type === 'PLAIN') {
          const value = convert(targets, pair.value, depth + 1);
          for (const item of value.type === 'array' ? value.children : [value]) {
            if (item.type !== 'object') fail('A merge key must refer to a mapping', pair.key);
            for (const child of item.children) {
              const childName = decodeString(child.key!);
              if (!merged.has(childName)) merged.set(childName, child);
            }
          }
        } else entries.set(name, convert(targets, pair.value, depth + 1));
      }
      const result = scalar('object', '');
      for (const [name, child] of merged) if (!entries.has(name)) attach(result, child, JSON.stringify(name));
      for (const [name, child] of entries) attach(result, child, JSON.stringify(name));
      return result;
    }
    if (isSeq(node)) {
      const result = scalar('array', '');
      for (const item of node.items) attach(result, convert(targets, item, depth + 1), null);
      return result;
    }
    const value = isScalar(node) ? node.value : null;
    if (value === null || value === undefined) return scalar('null', 'null');
    if (typeof value === 'boolean') return scalar('boolean', String(value));
    if (typeof value === 'number' || typeof value === 'bigint') {
      // YAML also allows +1 and .5; JSON needs 1 and 0.5.
      const written = isScalar(node) ? node.source?.replace(/^\+/, '').replace(/^(-?)\./, '$10.') : undefined;
      if (written && jsonNumber.test(written)) return scalar('number', written);
      if (typeof value === 'number' && !Number.isFinite(value)) fail('JSON cannot represent infinity or NaN', node);
      return scalar('number', String(value));
    }
    if (typeof value !== 'string') fail('This YAML type cannot be converted to JSON', node);
    return scalar('string', JSON.stringify(value));
  };

  const results = documents.map((doc) => {
    if (doc.errors.length) {
      const error = doc.errors[0];
      const message = error.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '');
      throw new InputError(message, error.linePos?.[0].line, error.linePos?.[0].col);
    }
    return convert(aliasTargets(doc as Document), doc.contents, 0);
  });
  if (results.length === 1) return { root: results[0], droppedTags };
  const all = scalar('array', '');
  for (const item of results) attach(all, item, null);
  return { root: all, droppedTags };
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
  const cell = (value = '') => (/[",\r\n]|^\s|\s$/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);
  // CSV readers skip blank lines, so a row that would be blank is written as one quoted empty cell.
  const line = (row: string[]) => Array.from({ length: columns.size }, (_, index) => cell(row[index])).join(',') || '""';
  return [[...columns.keys()].map(cell).join(','), ...rows.map(line)].join('\n');
}
