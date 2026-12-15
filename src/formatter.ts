import type { Options, Plugin } from 'prettier';
import type { SqlLanguage } from 'sql-formatter';
import { InputError, toInputError } from './errors';
import type { Action, FormatId, IndentSize, OutputFormat } from './formats';
import { parseJson, parseJsonLines, printJson, type DuplicateKey } from './json';

export type FormatRequest = {
  source: string;
  format: FormatId;
  variant: string;
  indent: IndentSize;
  sortKeys: boolean;
  action: Action;
};

export type FormatResult = {
  output: string;
  format: OutputFormat;
  /** Set when the output needs a different file extension than the format's default. */
  extension?: string;
  duplicates: DuplicateKey[];
};

const pluginLoaders = {
  babel: () => import('prettier/plugins/babel'),
  estree: () => import('prettier/plugins/estree'),
  html: () => import('prettier/plugins/html'),
  markdown: () => import('prettier/plugins/markdown'),
  postcss: () => import('prettier/plugins/postcss'),
  yaml: () => import('prettier/plugins/yaml'),
};
type PluginName = keyof typeof pluginLoaders;

async function prettify(source: string, parser: string, names: PluginName[], indent: number, options: Options = {}): Promise<string> {
  const [prettier, ...plugins] = await Promise.all([
    import('prettier/standalone'),
    ...names.map((name) => pluginLoaders[name]() as Promise<unknown>),
  ]);
  const result = await prettier.format(source, { tabWidth: indent, printWidth: 80, parser, plugins: plugins as Plugin[], ...options });
  return result.trimEnd();
}

async function formatXml(source: string, indent: number): Promise<string> {
  const { XMLValidator } = await import('fast-xml-parser');
  const validation = XMLValidator.validate(source);
  if (validation !== true) throw new InputError(validation.err.msg, validation.err.line, validation.err.col);
  const { default: xmlFormat } = await import('xml-formatter');
  // collapseContent keeps elements that contain text on one line, so their whitespace is not altered.
  return xmlFormat(source, { indentation: ' '.repeat(indent), lineSeparator: '\n', throwOnFailure: true, collapseContent: true });
}

async function runJson({ source, variant, indent, sortKeys, action }: FormatRequest): Promise<FormatResult> {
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
      return { output: jsonToYaml(root, indent), format: 'yaml', duplicates };
    }
    case 'to-csv': {
      const { jsonToCsv } = await import('./convert');
      return { output: jsonToCsv(root), format: 'csv', duplicates };
    }
    default:
      // Prettier keeps the comments. JSON Lines becomes a regular JSON array, which stays valid when indented.
      // Not every JSONC reader accepts trailing commas, so none are added.
      if (variant === 'jsonc') return json(await prettify(source, 'jsonc', ['babel', 'estree'], indent, { trailingComma: 'none' }), 'jsonc');
      return json(printJson(root, { indent, sortKeys }));
  }
}

async function run(request: FormatRequest): Promise<FormatResult> {
  const { source, format, variant, indent, action } = request;
  if (format === 'json') return runJson(request);
  if (format === 'yaml' && action === 'to-json') {
    const { yamlToJson } = await import('./convert');
    return { output: printJson(yamlToJson(source), { indent }), format: 'json', duplicates: [] };
  }
  const done = (output: string, extension?: string): FormatResult => ({ output, format, extension, duplicates: [] });
  switch (format) {
    case 'xml': return done(await formatXml(source, indent));
    case 'yaml': return done(await prettify(source, 'yaml', ['yaml'], indent));
    case 'html': return done(await prettify(source, 'html', ['html', 'postcss', 'babel', 'estree'], indent));
    case 'css': return done(await prettify(source, variant || 'css', ['postcss'], indent), variant || 'css');
    case 'javascript': return done(await prettify(source, 'babel', ['babel', 'estree'], indent));
    case 'typescript': return done(await prettify(source, 'babel-ts', ['babel', 'estree'], indent));
    case 'markdown': return done(await prettify(source, 'markdown', ['markdown', 'html', 'postcss', 'babel', 'estree', 'yaml'], indent));
    case 'sql': {
      const { format: formatSql } = await import('sql-formatter');
      return done(formatSql(source, { language: (variant || 'sql') as SqlLanguage, tabWidth: indent, keywordCase: 'upper' }));
    }
  }
}

export async function formatSource(request: FormatRequest): Promise<FormatResult> {
  const source = request.source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  if (!source.trim()) return { output: '', format: request.format, duplicates: [] };
  try {
    return await run({ ...request, source });
  } catch (error) {
    throw toInputError(error);
  }
}
