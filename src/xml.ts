/**
 * Indents XML that has already been validated. Only the whitespace between elements changes: an element that
 * directly contains text, CDATA or nothing but whitespace is copied exactly as written, and so are attribute values.
 */
import { InputError, positionAt } from './errors';
import { indentUnit } from './text';

type XmlNode = {
  type: 'element' | 'text' | 'cdata' | 'other';
  start: number;
  end: number;
  /** End of the opening tag of an element. */
  open: number;
  children: XmlNode[];
};

/** Removes extra whitespace between attributes; quoted values are kept. */
const tidyTag = (tag: string) => tag.replace(/"[^"]*"|'[^']*'|\s+/g, (part) => (/^\s/.test(part) ? ' ' : part)).replace(/ (?=\/?>$)/, '');

/** An indent of 0 puts all elements on one line. */
export function printXml(text: string, indent: number | 'tab'): string {
  const unit = indentUnit(indent);
  let pos = 0;

  function endOf(terminator: string, from: number): number {
    const at = text.indexOf(terminator, from);
    if (at === -1) {
      const { line, column } = positionAt(text, pos);
      throw new InputError(`Expected "${terminator}" before the end of the input`, line, column);
    }
    return at + terminator.length;
  }

  function fail(message: string): never {
    const { line, column } = positionAt(text, pos);
    throw new InputError(message, line, column);
  }

  /** Finds the end of a tag or a DOCTYPE, which can contain quoted ">" and an internal subset. */
  function endOfMarkup(): number {
    let depth = 0;
    for (let at = pos + 1; at < text.length; at++) {
      const char = text[at];
      if (char === '"' || char === "'") at = endOf(char, at + 1) - 1;
      else if (depth && text.startsWith('<!--', at)) at = endOf('-->', at + 4) - 1;
      else if (depth && text.startsWith('<?', at)) at = endOf('?>', at + 2) - 1;
      else if (char === '[') depth++;
      else if (char === ']') depth--;
      else if (char === '>' && depth <= 0) return at + 1;
    }
    return endOf('>', text.length);
  }

  const root: XmlNode = { type: 'element', start: 0, end: text.length, open: 0, children: [] };
  const parents = [root];
  while (pos < text.length) {
    const parent = parents[parents.length - 1];
    const add = (type: XmlNode['type'], end: number) => {
      const node: XmlNode = { type, start: pos, end, open: end, children: [] };
      parent.children.push(node);
      pos = end;
      return node;
    };
    if (text[pos] !== '<') {
      const next = text.indexOf('<', pos);
      const end = next === -1 ? text.length : next;
      // The validator misses this and a late declaration after a root element without content.
      if (parent === root && text.slice(pos, end).trim()) fail('Extra text at the end');
      add('text', end);
    } else if (text.startsWith('<!--', pos)) add('other', endOf('-->', pos + 4));
    else if (text.startsWith('<![CDATA[', pos)) add('cdata', endOf(']]>', pos + 9));
    else if (pos > 0 && /^<\?xml\s/.test(text.slice(pos, pos + 6))) fail('XML declaration allowed only at the start of the document');
    else if (text.startsWith('<?', pos)) add('other', endOf('?>', pos + 2));
    else if (text.startsWith('<!', pos)) add('other', endOfMarkup());
    else if (text[pos + 1] === '/') {
      pos = endOf('>', pos);
      if (parents.length > 1) parents.pop()!.end = pos;
    } else {
      // The validator accepts several root elements, but a well-formed document has one.
      if (parent === root && root.children.some((child) => child.type === 'element')) {
        fail('Found multiple root nodes');
      }
      const node = add('element', endOfMarkup());
      if (text[node.end - 2] !== '/') parents.push(node);
    }
  }

  const lines: string[] = [];
  const isBlank = (node: XmlNode) => node.type === 'text' && !text.slice(node.start, node.end).trim();
  const keepsSpace = (node: XmlNode) => /\sxml:space\s*=\s*["']preserve["']/.test(text.slice(node.start, node.open))
    || node.children.some((child) => child.type === 'cdata' || (child.type === 'text' && !isBlank(child)))
    || (node.children.length > 0 && node.children.every(isBlank));

  type Step = { node: XmlNode; depth: number } | string;
  const steps: Step[] = [];
  const pushChildren = (node: XmlNode, depth: number) => {
    for (let i = node.children.length - 1; i >= 0; i--) if (!isBlank(node.children[i])) steps.push({ node: node.children[i], depth });
  };
  pushChildren(root, 0);
  while (steps.length) {
    const step = steps.pop()!;
    if (typeof step === 'string') { lines.push(step); continue; }
    const { node, depth } = step;
    const pad = unit.repeat(depth);
    if (node.type !== 'element') { lines.push(pad + text.slice(node.start, node.end)); continue; }
    const tag = tidyTag(text.slice(node.start, node.open));
    if (node.children.length === 0 || keepsSpace(node)) {
      lines.push(pad + tag + text.slice(node.open, node.end));
      continue;
    }
    lines.push(pad + tag);
    steps.push(pad + text.slice(text.lastIndexOf('</', node.end - 1), node.end).replace(/\s+(?=>$)/, ''));
    pushChildren(node, depth + 1);
  }
  return lines.join(indent ? '\n' : '');
}
