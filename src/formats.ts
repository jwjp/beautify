/** Single source of truth for every supported format. UI, engines and static pages all read from here. */

export type FormatId = 'json' | 'yaml' | 'xml' | 'html' | 'css' | 'javascript' | 'typescript' | 'graphql' | 'sql' | 'markdown' | 'csv';
export type IndentSize = 2 | 4 | 'tab';
export const lineWidths = [80, 100, 120] as const;
export type LineWidth = (typeof lineWidths)[number];
export const keywordCases = ['upper', 'lower', 'preserve'] as const;
export type KeywordCase = (typeof keywordCases)[number];
export type Action = 'format' | 'minify' | 'to-yaml' | 'to-csv' | 'to-json' | 'to-markdown' | 'to-typescript';

type Variant = { id: string; name: string };

export type FormatDefinition = {
  id: FormatId;
  name: string;
  extension: string;
  /** Recognized file extensions, mapped to the variant they select (null keeps the current one). */
  files: Record<string, string | null>;
  /** Name of the highlight.js language; null shows plain text. */
  highlight: string | null;
  /** The first variant is the default. */
  variants?: readonly Variant[];
  /** Actions offered next to the main Beautify button. */
  actions: readonly Action[];
  sample: string;
  /** Tabs are not allowed in YAML indentation and change the meaning of some Markdown. */
  spacesOnly?: boolean;
  /** The engine wraps long lines at a chosen width. */
  hasWidth?: boolean;
};

export const formats: readonly FormatDefinition[] = [
  {
    id: 'json', name: 'JSON', extension: 'json', highlight: 'json',
    files: { json: 'json', webmanifest: 'json', jsonc: 'jsonc', jsonl: 'jsonl', ndjson: 'jsonl' },
    variants: [{ id: 'json', name: 'JSON' }, { id: 'jsonc', name: 'JSONC' }, { id: 'jsonl', name: 'JSON Lines' }],
    actions: ['minify', 'to-yaml', 'to-csv', 'to-typescript'],
    sample: '{"project":"beautify","version":"1.0.0","openSource":true,"features":["format","inspect","copy"],"settings":{"theme":"dark","indent":2},"contributors":[{"name":"Alex","role":"maintainer"},{"name":"Sam","role":"developer"}]}',
  },
  {
    id: 'yaml', name: 'YAML', extension: 'yaml', highlight: 'yaml', spacesOnly: true, hasWidth: true, files: { yaml: null, yml: null },
    actions: ['to-json'],
    sample: 'project: beautify\nversion: 1.0.0\nfeatures: [format, inspect, copy]\nsettings: { theme: dark, indent: 2 }\ncontributors:\n  - { name: Alex, role: maintainer }',
  },
  {
    id: 'xml', name: 'XML', extension: 'xml', highlight: 'xml',
    files: { xml: null, svg: null, xsd: null, xsl: null, xslt: null, rss: null, atom: null, plist: null }, actions: ['minify'],
    sample: '<project name="beautify"><version>1.0.0</version><features><feature>format</feature><feature>inspect</feature><feature>copy</feature></features></project>',
  },
  {
    id: 'html', name: 'HTML', extension: 'html', highlight: 'xml', hasWidth: true, files: { html: null, htm: null }, actions: [],
    sample: '<!doctype html><html lang="en"><head><title>Beautify</title><style>h1{color:#40d6bc}</style></head><body><main><h1>Make data make sense</h1><p>Beautiful formatting, right in your browser.</p></main></body></html>',
  },
  {
    id: 'css', name: 'CSS', extension: 'css', highlight: 'css', hasWidth: true, files: { css: 'css', scss: 'scss', less: 'less' },
    variants: [{ id: 'css', name: 'CSS' }, { id: 'scss', name: 'SCSS' }, { id: 'less', name: 'Less' }], actions: [],
    sample: '.card{display:flex;align-items:center;gap:1rem;padding:1.5rem;background:#fff;border-radius:12px}.card:hover{transform:translateY(-2px)}',
  },
  {
    id: 'javascript', name: 'JavaScript', extension: 'js', highlight: 'javascript', hasWidth: true,
    files: { js: null, jsx: null, mjs: null, cjs: null }, actions: [],
    sample: 'const contributors=[{name:"Alex",role:"maintainer"},{name:"Sam",role:"developer"}];function greet(name){return `Hello, ${name}!`};contributors.forEach(person=>console.log(greet(person.name)));',
  },
  {
    id: 'typescript', name: 'TypeScript', extension: 'ts', highlight: 'typescript', hasWidth: true,
    files: { ts: null, tsx: null, mts: null, cts: null }, actions: [],
    sample: 'interface Contributor{name:string;role:"maintainer"|"developer"}const contributors:Contributor[]=[{name:"Alex",role:"maintainer"}];export function greet({name}:Contributor):string{return `Hello, ${name}!`}',
  },
  {
    id: 'graphql', name: 'GraphQL', extension: 'graphql', highlight: 'graphql', hasWidth: true, files: { graphql: null, gql: null }, actions: [],
    sample: 'query Project($name:String!,$first:Int=10){project(name:$name){id name version contributors(first:$first){nodes{...Person}}}}fragment Person on Contributor{name role}',
  },
  {
    id: 'sql', name: 'SQL', extension: 'sql', highlight: 'sql', files: { sql: null },
    variants: [
      { id: 'sql', name: 'Standard SQL' }, { id: 'postgresql', name: 'PostgreSQL' }, { id: 'mysql', name: 'MySQL' },
      { id: 'mariadb', name: 'MariaDB' }, { id: 'sqlite', name: 'SQLite' }, { id: 'transactsql', name: 'SQL Server' },
      { id: 'plsql', name: 'Oracle PL/SQL' }, { id: 'bigquery', name: 'BigQuery' }, { id: 'snowflake', name: 'Snowflake' },
    ],
    actions: [],
    sample: 'select p.name,p.version,count(f.id) as feature_count from projects p left join features f on f.project_id=p.id where p.open_source=true group by p.id,p.name,p.version order by feature_count desc;',
  },
  {
    id: 'markdown', name: 'Markdown', extension: 'md', highlight: 'markdown', spacesOnly: true, files: { md: null, markdown: null }, actions: [],
    sample: '# Beautify\nA small tool for **readable code**.\n\n- Format JSON, YAML, and more\n- Inspect nested data\n- Keep your content in your browser\n\nVisit [GitHub](https://github.com).',
  },
  {
    id: 'csv', name: 'CSV', extension: 'csv', highlight: null, files: { csv: null, tsv: null }, actions: ['to-json', 'to-markdown'],
    sample: 'name,role,"commits",note\nAlex,"maintainer",128,"Reviews, releases"\nSam,developer,64,\n"Kim","designer",12,"Said ""hello"" first"',
  },
];

const byId = new Map(formats.map((item) => [item.id, item]));

export function getFormat(id: FormatId): FormatDefinition {
  return byId.get(id)!;
}

export function isFormatId(value: string): value is FormatId {
  return byId.has(value as FormatId);
}

export function defaultVariant(id: FormatId): string {
  return getFormat(id).variants?.[0].id ?? '';
}

export function formatFromFilename(filename: string): { format: FormatId; variant: string | null } | null {
  const extension = filename.toLowerCase().split('.').pop() ?? '';
  for (const item of formats) {
    if (Object.hasOwn(item.files, extension)) return { format: item.id, variant: item.files[extension] };
  }
  return null;
}

/** Keeps the name of an opened file, and its extension too unless the result is of another type. */
export function downloadName(opened: string | null, format: FormatId, extension = getFormat(format).extension): string {
  if (!opened) return `beautified.${extension}`;
  const source = formatFromFilename(opened);
  if (source?.format === format && (source.variant === null || source.variant === extension)) return opened;
  return `${opened.replace(/(.)\.[^.]*$/, '$1')}.${extension}`;
}

export const acceptedFiles = [...formats.flatMap((item) => Object.keys(item.files).map((ext) => `.${ext}`)), 'text/*'].join(',');
