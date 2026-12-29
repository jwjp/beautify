import hljs from 'highlight.js/lib/core';
import css from 'highlight.js/lib/languages/css';
import graphql from 'highlight.js/lib/languages/graphql';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { getFormat, type FormatId } from './formats';

for (const [name, language] of Object.entries({ css, graphql, javascript, json, markdown, sql, typescript, xml, yaml })) {
  hljs.registerLanguage(name, language);
}

/** Splits highlighted HTML into lines, closing and reopening spans that cross a line break. */
export function splitHighlighted(html: string): string[] {
  const open: string[] = [];
  return html.split('\n').map((line) => {
    const prefix = open.join('');
    for (const tag of line.match(/<span[^>]*>|<\/span>/g) ?? []) {
      if (tag === '</span>') open.pop(); else open.push(tag);
    }
    return prefix + line + '</span>'.repeat(open.length);
  });
}

/** highlight.js escapes the input, so the returned HTML only contains its own spans. */
export function highlightLines(text: string, format: FormatId): string[] | null {
  const language = getFormat(format).highlight;
  if (!language) return null;
  return splitHighlighted(hljs.highlight(text, { language, ignoreIllegals: true }).value);
}
