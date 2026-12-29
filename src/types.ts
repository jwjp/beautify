/** Writes TypeScript types for a JSON value. Objects in the same array are merged into one type. */
import { InputError } from './errors';
import { decodeString, type JsonNode } from './json';
import { indentUnit } from './text';

type Shape = {
  scalars: Set<string>;
  /** Number of objects seen here; a key found in fewer of them is optional. */
  objects: number;
  keys: Map<string, { shape: Shape; count: number }>;
  /** Everything found inside arrays at this place. */
  items: Shape | null;
};

/** The functions below call themselves for every level. */
const MAX_DEPTH = 500;

const empty = (): Shape => ({ scalars: new Set(), objects: 0, keys: new Map(), items: null });

function add(shape: Shape, node: JsonNode, depth = 0) {
  if (depth > MAX_DEPTH) throw new InputError(`Nesting deeper than ${MAX_DEPTH} levels is not supported`);
  if (node.type === 'array') {
    shape.items ??= empty();
    for (const child of node.children) add(shape.items, child, depth + 1);
  } else if (node.type === 'object') {
    shape.objects++;
    // The last value of a repeated key wins, as in JSON.parse.
    const children = new Map(node.children.map((child) => [decodeString(child.key!), child]));
    for (const [key, child] of children) {
      let entry = shape.keys.get(key);
      if (!entry) shape.keys.set(key, entry = { shape: empty(), count: 0 });
      entry.count++;
      add(entry.shape, child, depth + 1);
    }
  } else shape.scalars.add(node.type);
}

function typeName(key: string): string {
  const name = key.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join('');
  return /^\p{L}/u.test(name) ? name : `Type${name}`;
}

/** "users" holds a "User" and "categories" a "Category". */
const itemName = (name: string) => {
  if (/(?:^|[a-z])(?:news|series)$/i.test(name)) return `${name}Item`;
  if (/[^s]ies$/.test(name)) return name.replace(/ies$/, 'y');
  if (/(?:ss|tatus|x|sh|tch)es$/i.test(name)) return name.slice(0, -2);
  return /[^su]s$/.test(name) ? name.slice(0, -1) : `${name}Item`;
};

export function jsonToTypes(root: JsonNode, indent: number | 'tab'): string {
  const unit = indentUnit(indent);
  const declarations: { name: string; body: string }[] = [];
  const names = new Set<string>();

  function unique(wanted: string): string {
    let name = wanted;
    for (let n = 2; names.has(name); n++) name = `${wanted}${n}`;
    names.add(name);
    return name;
  }

  function declare(shape: Shape, wanted: string): string {
    const declaration = { name: unique(wanted), body: '' };
    // Placed before the types it uses.
    declarations.push(declaration);
    const lines = [...shape.keys].map(([key, { shape: child, count }]) => {
      const property = /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(key) ? key : JSON.stringify(key);
      return `${unit}${property}${count < shape.objects ? '?' : ''}: ${write(child, typeName(key))};`;
    });
    declaration.body = `{\n${lines.join('\n')}\n}`;
    const same = declarations.find((other) => other !== declaration && other.body === declaration.body);
    if (!same) return declaration.name;
    declarations.splice(declarations.indexOf(declaration), 1);
    names.delete(declaration.name);
    return same.name;
  }

  function write(shape: Shape, name: string): string {
    const parts = ['string', 'number', 'boolean'].filter((type) => shape.scalars.has(type));
    if (shape.objects) parts.push(shape.keys.size ? declare(shape, name) : 'Record<string, unknown>');
    if (shape.items) {
      const item = write(shape.items, itemName(name));
      // A union needs brackets, unless it is already inside those of an inner array.
      parts.push(item.includes(' | ') && !/^\([^()]*\)(?:\[\])+$/.test(item) ? `(${item})[]` : `${item}[]`);
    }
    if (shape.scalars.has('null')) parts.push('null');
    return parts.join(' | ') || 'unknown';
  }

  const shape = empty();
  add(shape, root);
  let alias = '';
  if (root.type === 'object' && shape.keys.size) declare(shape, 'Root');
  else {
    names.add('Root');
    alias = `export type Root = ${write(shape, 'Root')};`;
  }
  return [...(alias ? [alias] : []), ...declarations.map(({ name, body }) => `export interface ${name} ${body}`)].join('\n\n');
}
