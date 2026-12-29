/** Guesses the format of pasted text. It only answers when the signs are clear, because a wrong hint is worse than none. */
import { looksLikeCsv } from './csv';
import type { FormatId } from './formats';
import { parseJson, parseJsonLines } from './json';

export type Guess = { format: FormatId; variant: string | null };

/** The start is enough to tell formats apart and keeps every pattern below fast on the main thread. */
const SAMPLE_CHARS = 5_000;
/** Parsing runs again after every edit, so longer text is only judged by its start. */
const MAX_PARSE_CHARS = 50_000;

const htmlStart = /^<(?:!doctype\s+html|(?:html|head|body|div|span|p|a|ul|ol|li|table|form|section|article|main|nav|header|footer|script|style|link|meta|img|button|input|h[1-6])(?=[\s/>]))/i;
const sqlStart = /^(?:select\s[\s\S]*?\bfrom\s|select\s+[\d'(*]|insert\s+into\s|update\s+\S+\s+set\s|delete\s+from\s|merge\s+into\s|(?:create|alter|drop)\s+(?:or\s+replace\s+)?(?:temp(?:orary)?\s+|unique\s+)?(?:table|view|index|function|procedure|database|schema|trigger)\s|with\s+(?:recursive\s+)?\w+\s+as\s*\()/i;
const scriptLine = /^(?:import\s+(?:[\w*{][^\n]*\sfrom\s+)?['"]|export\s+(?:default|const|let|function|async|class|interface|type|enum|\{|\*)|(?:const|let|var)\s+[\w${[]|(?:async\s+)?function\b[^\n]*\(|class\s+\w+[^\n]*\{|(?:module\.)?exports\b|['"]use strict['"]|(?:interface|enum|namespace)\s+\w+[^\n]*\{|type\s+\w+(?:<[^\n]*>)?\s*=)/m;
const typeSigns = /^(?:export\s+)?(?:declare\s+|(?:const\s+)?enum\s+\w+\s*\{|interface\s+\w+|type\s+\w+(?:<[^\n]*>)?\s*=|import\s+type\s)|[\w)\]?]\s*:\s*(?:string|number|boolean|void|unknown|any|never)\b(?:\[\])?\s*[,;)=|{]/m;
const graphqlStart = /^(?:(?:query|mutation|subscription)\b\s*\w*\s*(?:\([^)]*\)\s*)?(?:@\w+[^{]*)?\{|fragment\s+\w+\s+on\s+\w+|(?:extend\s+)?(?:type|input)\s+\w+\s*(?:implements\s[\w\s&]+)?(?:@\w[^{]*)?\{\s*(?:[#"]|\w+\s*(?:\([^)]*\)\s*)?:\s*\[*[A-Z]\w*[\]!]*\s*[\w@}"#])|schema\s*\{|scalar\s+[A-Z]\w*\s*(?:\n|$)|directive\s+@)/;
/** Languages that are not supported but share braces and keywords with those that are. */
const otherLanguage = /^(?:package\s+[\w.]+;?\s*$|using\s+[\w.]+;|#include\b|func\s|fn\s|def\s+\w|public\s+(?:static|class|final|interface)\b)|^[ \t]*(?:int|long|double|float|char|String|void|bool|boolean)\s+\w+\s*[;=(]/m;
const cssAtRule = /^@(?:media|import|charset|font-face|keyframes|supports|layer|use|mixin|include)\b/;
const cssVariable = /^[$@][\w-]+\s*:[^;{}\n]*;\s*/;
const cssSelector = /^[.#*:[\w&][^{};]*$/;
const cssBody = /^\s*(?:[\w-]+\s*:\s*[^=;{}\s][^;{}]*[;}]|[.#&][^{};]*\{|\/[/*])/;

// Split at the first brace instead of one large pattern, which could backtrack for minutes on unlucky input.
function isCss(text: string): boolean {
  let rest = text;
  while (cssVariable.test(rest)) rest = rest.replace(cssVariable, '');
  if (cssAtRule.test(rest)) return true;
  const brace = rest.indexOf('{');
  const selector = rest.slice(0, brace).trimEnd();
  // "key: {" is YAML; a selector never ends with a colon.
  return brace > 0 && !selector.endsWith(':') && cssSelector.test(selector) && cssBody.test(rest.slice(brace + 1));
}

/** Removes comments and blank lines before the first statement. */
const skipComments = (text: string, line: RegExp) => {
  let rest = text;
  for (;;) {
    const next = rest.replace(line, '').replace(/^\s*\/\*[\s\S]*?\*\//, '').trimStart();
    if (next === rest) return rest;
    rest = next;
  }
};

function guessJson(text: string): Guess | null {
  const json = (variant: string): Guess => ({ format: 'json', variant });
  const attempt = (parse: () => unknown) => { try { parse(); return true; } catch { return false; } };
  if (text.length <= MAX_PARSE_CHARS) {
    if (attempt(() => parseJson(text))) return json('json');
    if (attempt(() => parseJsonLines(text))) return json('jsonl');
    if (attempt(() => parseJson(text, { relaxed: true }))) return json('jsonc');
  }
  // Broken or very long JSON is still recognized by how it starts.
  return /^(?:\{\s*"(?:[^"\\\n]|\\.)*"\s*:|\[\s*(?:[{["\]]|-?\d))/.test(text.slice(0, SAMPLE_CHARS)) ? json('json') : null;
}

export function detectFormat(source: string): Guess | null {
  const text = source.replace(/^\ufeff/, '').trim();
  if (/^[{[]/.test(text)) return guessJson(text);
  const start = text.slice(0, SAMPLE_CHARS);
  const only = (format: FormatId, variant: string | null = null): Guess => ({ format, variant });

  const markup = start.replace(/^(?:<!--[\s\S]*?-->\s*)+/, '');
  if (/^<\?xml\s/.test(markup)) return only('xml');
  if (htmlStart.test(markup)) return only('html');
  if (/^<[A-Za-z_][\w:.-]*(?:\s[^<>]*)?\/?>/.test(markup) && text.endsWith('>')) return only('xml');

  if (sqlStart.test(skipComments(start, /^\s*--[^\n]*(?:\n|$)/))) return only('sql');

  if (graphqlStart.test(skipComments(start, /^\s*(?:#[^\n]*(?:\n|$)|"""[\s\S]*?""")/))) return only('graphql');

  const code = skipComments(start, /^\s*\/\/[^\n]*(?:\n|$)/);
  if (otherLanguage.test(code)) return null;
  if (scriptLine.test(code) && !/^#{1,6} |^```/m.test(start)) return only(typeSigns.test(code) ? 'typescript' : 'javascript');
  if (isCss(code)) {
    if (/^\s*\$[\w-]+\s*:|@(?:use|mixin|include|extend|function)\b/m.test(code)) return only('css', 'scss');
    if (/^\s*@(?!media|import|charset|font-face|keyframes|supports|layer|page|namespace)[\w-]+\s*:/m.test(code)) return only('css', 'less');
    return only('css', 'css');
  }

  const frontMatter = /^---\n[\s\S]*?\n---\n+(?=\S)/.exec(start.replaceAll('\r\n', '\n'));
  const body = frontMatter ? start.replaceAll('\r\n', '\n').slice(frontMatter[0].length) : start;
  const lines = start.split(/\r?\n/).filter((line) => line.trim() && !/^\s*#/.test(line));
  const pairs = lines.filter((line) => /^\s*(?:- +)*(?:[\w./$-]+|"[^"]*"|'[^']*')\s*:(?:\s|$)/.test(line)).length;
  const items = lines.filter((line) => /^\s*- /.test(line) || /^(?:---|\.\.\.)\s*$/.test(line)).length;
  // A list that starts with plain text is more likely prose than YAML.
  const isYaml = pairs > 0 && !/^\s*- (?![^\n]*:(?:\s|$))/.test(lines[0]) && lines.length > 1 && pairs + items >= lines.length * 0.7;
  if (isYaml && !(frontMatter && /^#{1,6} \S/m.test(body))) return only('yaml');
  if (/^#{1,6} \S/.test(body) || (/^(?:#{1,6} \S|```)/m.test(body) && /^(?:[-*] |\d+\. |> |\|.*\|)|\[[^\]\n]{1,200}\]\([^)\n]{1,300}\)/m.test(body))) return only('markdown');
  // The last line of a long text is probably cut.
  if (looksLikeCsv(text.length > SAMPLE_CHARS ? start.slice(0, start.lastIndexOf('\n')) : start.replaceAll('\r\n', '\n'))) return only('csv');
  return null;
}

/** True for a single JSON document written over several lines. */
function isSpreadOut(source: string): boolean {
  if (!source.trim().includes('\n')) return false;
  try { parseJson(source); return true; } catch { return false; }
}

/** The guess, unless the current choice already reads that text. */
export function suggestFormat(source: string, format: FormatId, variant: string): Guess | null {
  const guess = detectFormat(source);
  if (!guess) return null;
  // One line of JSON Lines is also JSON, and a mistake in one line should not hide the right type.
  if (guess.variant === 'json' && variant === 'jsonl' && (source.length > MAX_PARSE_CHARS || !isSpreadOut(source))) return null;
  if (guess.format === format) return guess.variant === null || guess.variant === variant || guess.variant === 'css' || (guess.variant === 'json' && variant === 'jsonc') ? null : guess;
  if (guess.format === 'javascript' && format === 'typescript') return null;
  if ((guess.format === 'html' || guess.format === 'xml') && ['html', 'xml', 'markdown'].includes(format)) return format === 'html' && /^\s*<\?xml/.test(source) ? guess : null;
  // Every JSON document is also valid YAML.
  if (guess.format === 'json' && format === 'yaml') return null;
  return guess;
}
