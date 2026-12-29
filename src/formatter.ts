import type { Options, Plugin } from 'prettier';
import type { SqlLanguage } from 'sql-formatter';
import { InputError, positionAt, toInputError } from './errors';
import { getFormat, type Action, type FormatId, type IndentSize, type KeywordCase, type LineWidth } from './formats';
import { parseJson, parseJsonLines, printJson, type Finding } from './json';
import { printXml } from './xml';

export type FormatRequest = {
  source: string;
  format: FormatId;
  variant: string;
  indent: IndentSize;
  sortKeys: boolean;
  action: Action;
  /** Used by formats with `hasWidth`, and by JSONC. */
  width?: LineWidth;
  /** SQL only. */
  keywordCase?: KeywordCase;
};

export type FormatResult = {
  output: string;
  format: FormatId;
  /** Set when the output needs a different file extension than the format's default. */
  extension?: string;
  duplicates: Finding[];
  /** YAML tags such as !Ref that JSON has no place for. */
  droppedTags?: Finding[];
  /** Lines of CSV rows that do not have as many values as the header. */
  unevenRows?: number[];
};

const pluginLoaders = {
  babel: () => import('prettier/plugins/babel'),
  graphql: () => import('prettier/plugins/graphql'),
  estree: () => import('prettier/plugins/estree'),
  html: () => import('prettier/plugins/html'),
  markdown: () => import('prettier/plugins/markdown'),
  postcss: () => import('prettier/plugins/postcss'),
  yaml: () => import('prettier/plugins/yaml'),
};
type PluginName = keyof typeof pluginLoaders;

const tabs = (indent: IndentSize) => (indent === 'tab' ? { useTabs: true, tabWidth: 4 } : { tabWidth: indent });

async function prettify(source: string, parser: string, names: PluginName[], { indent, width = 80 }: FormatRequest, options: Options = {}): Promise<string> {
  const [prettier, ...plugins] = await Promise.all([
    import('prettier/standalone'),
    ...names.map((name) => pluginLoaders[name]() as Promise<unknown>),
  ]);
  const result = await prettier.format(source, { ...tabs(indent), printWidth: width, parser, plugins: plugins as Plugin[], ...options });
  return result.trimEnd();
}

async function formatXml(source: string, indent: IndentSize | 0): Promise<string> {
  // Blank lines before the declaration are not allowed, but easily copied along.
  const blank = /^\s+(?=<\?xml\s)/.exec(source)?.[0];
  if (blank) {
    try { return await formatXml(source.slice(blank.length), indent); } catch (error) {
      const { message, line, column } = toInputError(error);
      throw new InputError(message, line && line + blank.split('\n').length - 1, column);
    }
  }
  const { XMLValidator } = await import('fast-xml-parser');
  const validation = XMLValidator.validate(source);
  if (validation !== true) throw new InputError(validation.err.msg, validation.err.line, validation.err.col);
  return printXml(source, indent);
}

/**
 * Placeholders of common database libraries. Without these, sql-formatter splits "%s" into "% s" or rejects ":id".
 * A colon after a word, bracket or another colon is an array slice, a path or a cast instead.
 */
const sqlPlaceholders = [
  { regex: String.raw`%\(\w+\)s` },
  { regex: String.raw`%s\b` },
  { regex: '(?<![\\w:\\])"\'`]):[A-Za-z_]\\w*' },
  { regex: String.raw`[#$]\{[^{}\n]+\}` },
  // Jinja, used by dbt and Airflow.
  { regex: String.raw`\{\{[\s\S]*?\}\}` },
  { regex: String.raw`\{%[\s\S]*?%\}` },
];

/** Offset of the first {{ outside quotes and comments. */
function findTemplate(source: string): number | null {
  const match = /^[^#'"\n]*?(?=\{\{)/m.exec(source);
  return match && match.index + match[0].length;
}

function templateError(source: string, offset: number): InputError {
  const { line, column } = positionAt(source, offset);
  return new InputError('Template code in {{ }} is not YAML and would be broken. Put it in quotes or format the rendered file', line, column);
}

/** Unquoted {{ x }} is a nested mapping in YAML, and printing it as "{ { x } }" would break Helm and Ansible templates. */
async function formatYaml(request: FormatRequest): Promise<string> {
  const output = await prettify(request.source, 'yaml', ['yaml'], request);
  const count = (text: string) => text.split('{{').length;
  if (count(output) < count(request.source)) throw templateError(request.source, findTemplate(request.source) ?? request.source.indexOf('{{'));
  return output;
}

async function formatSqlSource({ source, variant, indent, keywordCase = 'upper' }: FormatRequest): Promise<string> {
  const language = variant || 'sql';
  // DELIMITER belongs to the mysql command line client. Formatting would split "//" and break the script.
  const delimiter = /^[ \t]*DELIMITER[ \t]+[^\s\w'"(),=]+[ \t]*$/im.exec(source);
  if (delimiter && ['sql', 'mysql', 'mariadb'].includes(language)) {
    const { line } = positionAt(source, delimiter.index);
    throw new InputError('DELIMITER is a command of the mysql client, not SQL. Format the statements without it', line, 1);
  }
  const { format } = await import('sql-formatter');
  return format(source, { language: language as SqlLanguage, ...tabs(indent), keywordCase, paramTypes: { custom: sqlPlaceholders } });
}

async function runJson(request: FormatRequest): Promise<FormatResult> {
  const { source, variant, indent, sortKeys, action } = request;
  const lines = variant === 'jsonl';
  const { root, duplicates } = lines ? parseJsonLines(source) : parseJson(source, { relaxed: variant === 'jsonc' });
  const json = (output: string, extension = 'json'): FormatResult => ({ output, format: 'json', extension, duplicates });
  switch (action) {
    case 'minify':
      return lines
        ? json(root.children.map((node) => printJson(node, { indent: 0, sortKeys })).join('\n'), 'jsonl')
        : json(printJson(root, { indent: 0, sortKeys }));
    case 'to-yaml': {
      const { jsonToYaml } = await import('./convert');
      return { output: jsonToYaml(root, indent === 'tab' ? 2 : indent), format: 'yaml', duplicates };
    }
    case 'to-csv': {
      const { jsonToCsv } = await import('./csv');
      return { output: jsonToCsv(root), format: 'csv', duplicates };
    }
    case 'to-typescript': {
      const { jsonToTypes } = await import('./types');
      return { output: jsonToTypes(root, indent), format: 'typescript', duplicates };
    }
    default:
      // Prettier keeps the comments. JSON Lines becomes a regular JSON array, which stays valid when indented.
      // Not every JSONC reader accepts trailing commas, so none are added.
      if (variant === 'jsonc') return json(await prettify(source, 'jsonc', ['babel', 'estree'], request, { trailingComma: 'none' }), 'jsonc');
      return json(printJson(root, { indent, sortKeys }));
  }
}

async function runCsv({ source, indent, action }: FormatRequest): Promise<FormatResult> {
  const { csvToJson, csvToMarkdown, parseCsv, printCsv } = await import('./csv');
  const table = parseCsv(source);
  const shared = { duplicates: [], unevenRows: table.uneven };
  if (action === 'to-json') {
    const { root, duplicates } = csvToJson(table);
    return { ...shared, output: printJson(root, { indent }), format: 'json', extension: 'json', duplicates };
  }
  if (action === 'to-markdown') return { ...shared, output: csvToMarkdown(table), format: 'markdown' };
  return { ...shared, output: printCsv(table), format: 'csv', extension: table.delimiter === '\t' ? 'tsv' : 'csv' };
}

async function run(request: FormatRequest): Promise<FormatResult> {
  const { source, format, variant, indent, action } = request;
  if (format === 'json') return runJson(request);
  if (format === 'csv') return runCsv(request);
  if (format === 'yaml' && action === 'to-json') {
    const { yamlToJson } = await import('./convert');
    try {
      const { root, droppedTags } = yamlToJson(source);
      return { output: printJson(root, { indent }), format: 'json', duplicates: [], droppedTags };
    } catch (error) {
      const template = findTemplate(source);
      throw template !== null && toInputError(error).message.startsWith('Only simple keys') ? templateError(source, template) : error;
    }
  }
  const done = (output: string, extension?: string): FormatResult => ({ output, format, extension, duplicates: [] });
  switch (format) {
    case 'xml': return done(await formatXml(source, action === 'minify' ? 0 : indent));
    case 'yaml': return done(await formatYaml(request));
    case 'html': return done(await prettify(source, 'html', ['html', 'postcss', 'babel', 'estree'], request));
    case 'css': return done(await prettify(source, variant || 'css', ['postcss'], request), variant || 'css');
    case 'javascript': return done(await prettify(source, 'babel', ['babel', 'estree'], request));
    case 'typescript': return done(await prettify(source, 'babel-ts', ['babel', 'estree'], request));
    case 'markdown': return done(await prettify(source, 'markdown', ['markdown', 'html', 'postcss', 'babel', 'estree', 'yaml'], request));
    case 'graphql': return done(await prettify(source, 'graphql', ['graphql'], request));
    case 'sql': return done(await formatSqlSource(request));
  }
}

export async function formatSource(request: FormatRequest): Promise<FormatResult> {
  const source = request.source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const indent = request.indent === 'tab' && request.action === 'format' && getFormat(request.format).spacesOnly ? 2 : request.indent;
  if (!source.trim()) return { output: '', format: request.format, duplicates: [] };
  try {
    return await run({ ...request, source, indent });
  } catch (error) {
    throw toInputError(error);
  }
}
