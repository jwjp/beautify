import { describe, expect, it } from 'vitest';
import { decodeBytes, detectEncoding } from './encoding';
import { defaultVariant, downloadName, formatFromFilename, formats, getFormat, type FormatId } from './formats';
import { formatSource, type FormatRequest } from './formatter';
import { highlightLines } from './highlight';
import { jsonPath, parseJson, printJson } from './json';
import { localizeError } from './errorMessages';
import { diffTexts } from './lineDiff';
import { parsePreferences } from './preferences';
import { counted, findMatches } from './text';

const run = (source: string, format: FormatId, options: Partial<FormatRequest> = {}) =>
  formatSource({ source, format, variant: defaultVariant(format), indent: 2, sortKeys: false, action: 'format', ...options });
const text = async (...args: Parameters<typeof run>) => (await run(...args)).output;

describe('JSON', () => {
  it('keeps numbers, key order and duplicate keys exactly as written', async () => {
    const source = '{"id":12345678901234567890,"p":1.0,"e":1e400,"n":-0,"10":1,"2":"\\u0041\\/","a":1,"a":2}';
    const result = await run(source, 'json');
    expect(result.output.replace(/\n */g, '').replaceAll('": ', '":')).toBe(source);
    expect(result.duplicates).toEqual([{ key: 'a', line: 1 }]);
  });

  it('matches JSON.stringify for ordinary values', async () => {
    const value = { a: [], b: {}, c: [1, [2, { d: null }]], e: 'x\n"y"', f: [true, false, -1.5e10], '': 0 };
    for (const indent of [2, 4] as const) expect(await text(JSON.stringify(value), 'json', { indent })).toBe(JSON.stringify(value, null, indent));
    expect(await text(JSON.stringify(value, null, 4), 'json', { action: 'minify' })).toBe(JSON.stringify(value));
  });

  it.each([
    '{"a":}', '{"a":1,}', '[1,]', '[,1]', '{a:1}', '[1 2]', '01', '1.', '.5', '+1', '-', '"a', '"\t"', '"\\x"', '"\\u12"',
    '[1]]', '{"a":1}{"b":2}', 'nul', 'truex', "{'a':1}", '[', '{"a"', '// c\n1', 'NaN', '{"a":1 "b":2}',
  ])('rejects %j like JSON.parse', async (source) => {
    expect(() => JSON.parse(source)).toThrow();
    await expect(run(source, 'json')).rejects.toThrow();
  });

  it('reports the error position', async () => {
    await expect(run('{\r\n "a":1,\r\n "b":\r\n}', 'json')).rejects.toMatchObject({ line: 4, column: 1 });
  });

  it('sorts keys recursively without touching values', async () => {
    expect(await text('{"b":{"z":1.0,"y":[{"d":1,"c":2}]},"a":1}', 'json', { sortKeys: true, action: 'minify' }))
      .toBe('{"a":1,"b":{"y":[{"c":2,"d":1}],"z":1.0}}');
  });

  it('keeps JSONC comments when formatting and drops them when minifying', async () => {
    const source = '{"a":1.0, // note\n"b":[1,2],}';
    expect(await text(source, 'json', { variant: 'jsonc' })).toContain('"a": 1.0, // note');
    expect(await text(source, 'json', { variant: 'jsonc', action: 'minify' })).toBe('{"a":1.0,"b":[1,2]}');
  });

  it('reads JSON Lines and reports the failing line', async () => {
    expect(JSON.parse(await text('{"a":1}\n\n{"a":2}\n', 'json', { variant: 'jsonl' }))).toEqual([{ a: 1 }, { a: 2 }]);
    expect(await text('{"a": 1}\n{"a": 2}', 'json', { variant: 'jsonl', action: 'minify' })).toBe('{"a":1}\n{"a":2}');
    await expect(run('{"a":1}\n{"a":}', 'json', { variant: 'jsonl' })).rejects.toMatchObject({ line: 2, column: 6 });
  });

  it('handles deep nesting without overflowing the stack', async () => {
    const deep = '['.repeat(1500) + ']'.repeat(1500);
    expect(printJson(parseJson(deep).root, { indent: 0 })).toBe(deep);
    await expect(run('['.repeat(100_000), 'json')).rejects.toThrow('Nesting deeper');
  });

  it('builds readable paths', () => {
    const { root } = parseJson('{"users":[{"first name":"A"}]}');
    expect(jsonPath(root.children[0].children[0].children[0])).toBe('$.users[0]["first name"]');
  });
});

describe('conversion', () => {
  it('round-trips JSON through YAML', async () => {
    const source = '{"id":12345678901234567890,"v":1.0,"s":["yes","01","a: b","# x","","줄\\n바꿈","한글"," pad "],"o":{},"l":[],"n":[[1,[2]],{"k":{"d":null}}],"true":"null","-":"-"}';
    for (const indent of [2, 4] as const) {
      const yaml = await text(source, 'json', { action: 'to-yaml', indent });
      expect(await text(await text(yaml, 'yaml', { action: 'to-json' }), 'json', { action: 'minify' })).toBe(source);
    }
  });

  it('resolves anchors, merge keys and several documents', async () => {
    const yaml = 'base: &b {x: 1, y: 2}\nuse:\n  <<: *b\n  y: 3\n---\n- 0x10\n';
    expect(JSON.parse(await text(yaml, 'yaml', { action: 'to-json' }))).toEqual([{ base: { x: 1, y: 2 }, use: { x: 1, y: 3 } }, [16]]);
  });

  it('reports custom YAML tags that JSON cannot keep', async () => {
    const result = await run('A: !Ref Bucket\nB: !!str 1\nC: !GetAtt [a, b]', 'yaml', { action: 'to-json' });
    expect(JSON.parse(result.output)).toEqual({ A: 'Bucket', B: '1', C: ['a', 'b'] });
    expect(result.droppedTags).toEqual([{ key: '!Ref', line: 1 }, { key: '!GetAtt', line: 3 }]);
  });

  it('rejects YAML that JSON cannot represent or that refers to itself', async () => {
    await expect(run('a: .inf', 'yaml', { action: 'to-json' })).rejects.toThrow('infinity');
    await expect(run('a: &a [*a]', 'yaml', { action: 'to-json' })).rejects.toThrow();
    await expect(run('a: [1\nb: 2', 'yaml', { action: 'to-json' })).rejects.toMatchObject({ line: 2 });
  });

  it('reads thousands of aliases quickly and uses the latest anchor of a name', async () => {
    const start = performance.now();
    const { output } = await run(`a: &a 1\n${Array.from({ length: 5000 }, (_, i) => `k${i}: *a`).join('\n')}`, 'yaml', { action: 'to-json' });
    expect(JSON.parse(output).k4999).toBe(1);
    expect(performance.now() - start).toBeLessThan(5000);
    expect(JSON.parse(await text('a: &x 1\nb: *x\nc: &x 2\nd: *x', 'yaml', { action: 'to-json' }))).toEqual({ a: 1, b: 1, c: 2, d: 2 });
  });

  it('keeps every digit of YAML numbers and reads an empty document as null', async () => {
    expect(await text('[.12345678901234567890, -.5, +12345678901234567890]', 'yaml', { action: 'to-json' }))
      .toBe('[\n  0.12345678901234567890,\n  -0.5,\n  12345678901234567890\n]');
    expect(await text('# nothing here', 'yaml', { action: 'to-json' })).toBe('null');
  });

  it('writes YAML that other readers accept', async () => {
    const key = 'k'.repeat(1100);
    const source = JSON.stringify({ [key]: { a: [1] }, l: [{ [key]: 1, b: 2 }], s: '\u0085\u2028\u007f' });
    const yaml = await text(source, 'json', { action: 'to-yaml' });
    expect(yaml).toContain(`? ${key}\n:\n  a:`);
    expect(yaml).toContain('"\\u0085\\u2028\\u007f"');
    expect(JSON.parse(await text(yaml, 'yaml', { action: 'to-json' }))).toEqual(JSON.parse(source));
  });

  it('flattens JSON into CSV', async () => {
    expect(await text('[{"id":1.0,"u":{"n":"A, \\"B\\""}},{"id":2,"tags":[1,2],"x":null}]', 'json', { action: 'to-csv' }))
      .toBe('id,u.n,tags,x\n1.0,"A, ""B""",,\n2,,"[1,2]",');
    await expect(run('[{"a.b":1,"a":{"b":2}}]', 'json', { action: 'to-csv' })).rejects.toThrow('a.b');
  });
});

describe('JSON to TypeScript', () => {
  const types = (source: string, options: Partial<FormatRequest> = {}) => text(source, 'json', { action: 'to-typescript', ...options });

  it('merges objects in arrays and names nested types', async () => {
    expect(await types('{"id":1,"users":[{"name":"A","first-name":null},{"name":2,"tags":[]}],"o":{},"categories":[{"x":[[1,"a"]]}]}')).toBe(`export interface Root {
  id: number;
  users: User[];
  o: Record<string, unknown>;
  categories: Category[];
}

export interface User {
  name: string | number;
  "first-name"?: null;
  tags?: unknown[];
}

export interface Category {
  x: (string | number)[][];
}`);
  });

  it('reuses equal types and keeps different ones apart', async () => {
    expect(await types('{"a":{"p":{"x":1}},"b":{"p":{"x":"1"}},"c":{"p":{"x":2}}}')).toBe('export interface Root {\n  a: A;\n  b: B;\n  c: A;\n}\n\nexport interface A {\n  p: P;\n}\n\nexport interface P {\n  x: number;\n}\n\nexport interface B {\n  p: P2;\n}\n\nexport interface P2 {\n  x: string;\n}');
  });

  it('finds the singular of common endings', async () => {
    const output = await types(JSON.stringify(Object.fromEntries(['addresses', 'statuses', 'boxes', 'causes', 'news', 'series', 'status'].map((name) => [name, [{ [name]: 1 }]]))));
    for (const name of ['Address', 'Status', 'Box', 'Cause', 'NewsItem', 'SeriesItem', 'StatusItem']) expect(output).toContain(`interface ${name} {`);
    await expect(types('['.repeat(1000) + ']'.repeat(1000))).rejects.toThrow('Nesting deeper than 500');
  });

  it('writes valid TypeScript for other roots and odd keys', async () => {
    expect(await types('[{"a":1},{"a":null}]')).toBe('export type Root = RootItem[];\n\nexport interface RootItem {\n  a: number | null;\n}');
    expect(await types('{"a":1}\n{"b":2}', { variant: 'jsonl' })).toContain('a?: number;');
    for (const source of ['1', '[]', '{}', '{"":{"a":1},"1":{"b":1},"한글":{"c":1},"a b":{"d":1},"root":{"e":1},"__proto__":{"f":1}}']) await run(await types(source), 'typescript');
  });
});

describe('CSV', () => {
  const csv = (source: string, options: Partial<FormatRequest> = {}) => text(source, 'csv', options);
  const toJson = async (source: string) => JSON.parse(await csv(source, { action: 'to-json' }));

  it('only removes quotes that say nothing', async () => {
    expect(await csv('"a","b c", d\r\n"007","x, y","say ""hi"""\r\n\r\n"","true",')).toBe('a,b c," d"\n"007","x, y","say ""hi"""\n"","true",');
    expect(await csv('a;b\n"1,5";"x;y"')).toBe('a;b\n1,5;"x;y"');
    expect(await run('a\tb\n"1 2"\t3', 'csv')).toMatchObject({ output: 'a\tb\n1 2\t3', extension: 'tsv' });
  });

  it('keeps types and digits when converting to JSON', async () => {
    const source = 'id,code,zip,ok,note,empty\n12345678901234567890,"42",007,true,"line 1\nline 2",';
    expect((await csv(source, { action: 'to-json' })).replace(/\n */g, '')).toBe('[{"id": 12345678901234567890,"code": "42","zip": "007","ok": true,"note": "line 1\\nline 2","empty": null}]');
    expect(await toJson('a,b')).toEqual([]);
  });

  it('reports uneven rows and repeated columns', async () => {
    const result = await run('a,,a\n1,2\n"x\ny",2,3\n1,2,3,4', 'csv', { action: 'to-json' });
    expect(result.unevenRows).toEqual([2, 5]);
    expect(result.duplicates).toEqual([{ key: 'a', line: 1 }]);
    expect(JSON.parse(result.output)[2]).toEqual({ a: 3, 'column 2': 2, 'column 4': 4 });
  });

  it('reads quotes after a space and the delimiter line of Excel', async () => {
    expect(await csv('a, "b, c"\n1, "2, ""3""" , 4')).toBe('a,"b, c"\n1,"2, ""3"""," 4"');
    expect(await csv('a, "b" c\n1,2')).toBe('a," ""b"" c"\n1,2');
    expect(await run('sep=;\na,x;b\n1;2;3', 'csv')).toMatchObject({ output: 'sep=;\na,x;b\n1;2;3', unevenRows: [3] });
    const start = performance.now();
    await csv(' "a" x,'.repeat(20_000));
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it('writes an aligned Markdown table', async () => {
    expect(await csv('name,n\n한글,"a|b\nc"', { action: 'to-markdown' })).toBe('| name | n         |\n| ---- | --------- |\n| 한글 | a\\|b<br>c |');
  });

  it('reads what JSON to CSV writes', async () => {
    const value = [{ id: 1.5, name: 'A, "B"', note: ' x\n' }, { id: null, name: '한글', note: null }];
    expect(await toJson(await text(JSON.stringify(value), 'json', { action: 'to-csv' }))).toEqual(value);
  });

  it('reads a large file quickly', async () => {
    const start = performance.now();
    await csv('id,name,note\n' + '1,Kim,"a, b"\n'.repeat(100_000), { action: 'to-json' });
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe('other formats', () => {
  it('reads XML after blank lines and keeps error lines right', async () => {
    expect(await text('\n\n <?xml version="1.0"?><a/>', 'xml')).toBe('<?xml version="1.0"?>\n<a/>');
    await expect(run('\n\n<?xml version="1.0"?>\n<a>\n<b></a>', 'xml')).rejects.toMatchObject({ line: 5 });
  });

  it('minifies XML without touching text', async () => {
    expect(await text('<?xml version="1.0"?>\n<a>\n  <!-- c -->\n  <b x="1"\n y="2"> t </b>\n  <c/>\n</a>', 'xml', { action: 'minify' })).toBe('<?xml version="1.0"?><a><!-- c --><b x="1" y="2"> t </b><c/></a>');
  });

  it.each(formats.map((item) => item.id))('formats the %s sample and is stable when repeated', async (format) => {
    const once = await text(getFormat(format).sample, format);
    expect(once).toContain('\n');
    expect(await text(once, format)).toBe(once);
  });

  it.each([
    ['postgresql', "select a::jsonb->>'k', $1 from t"],
    ['postgresql', 'create function f() returns int as $$ begin return 1; end $$ language plpgsql'],
    ['mysql', 'select `a` from `t` where x="1" # note\n limit 5'],
    ['transactsql', 'select top 5 [a b] from [dbo].[t]'],
  ])('formats %s syntax', async (variant, source) => {
    expect(await text(source, 'sql', { variant })).toMatch(/^(SELECT|CREATE)/);
  });

  it('accepts every SQL dialect in the registry', async () => {
    for (const { id } of getFormat('sql').variants!) expect(await text('select 1', 'sql', { variant: id })).toBe('SELECT\n  1');
  });

  it('formats CSS and JavaScript inside HTML and Markdown', async () => {
    expect(await text('<style>.a{color:red}</style><script>const a={b:1}</script>', 'html')).toMatch(/color: red;[\s\S]*const a = \{ b: 1 \};/);
    expect(await text('```js\nconst a={b:1}\n```', 'markdown')).toContain('const a = { b: 1 };');
  });

  it('does not alter whitespace in mixed XML content', async () => {
    expect(await text('<r><p>Hello <b>big</b> world</p><v> 1 </v></r>', 'xml')).toBe('<r>\n  <p>Hello <b>big</b> world</p>\n  <v> 1 </v>\n</r>');
    await expect(run('<a>\n<b></a>', 'xml')).rejects.toMatchObject({ line: 2 });
    await expect(run('<a/>\n<b/>', 'xml')).rejects.toMatchObject({ line: 2, column: 1 });
  });

  it.each([
    '<sep> </sep>', '<c>\n</c>', '<t>\n  hi\n</t>', '<p>a <b>b</b>\n  <i> c </i> d</p>', '<a><![CDATA[ <x>\n ]]></a>',
    '<a xml:space="preserve"> <b/> </a>', `<a x="1 > 2" y='q "z"' z="1\n  2"/>`, '<a>&lt;&#10;</a>',
  ])('keeps the content of %j', async (source) => {
    expect(await text(`<r>${source}</r>`, 'xml')).toBe(`<r>\n  ${source}\n</r>`);
  });

  it('handles XML declarations, internal subsets, comments and deep nesting', async () => {
    const source = '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "b"><!-- c -->]><!-- c --><r  a = "1"\n b="2" ><x /><y></y></r >';
    expect(await text(source, 'xml')).toBe('<?xml version="1.0"?>\n<!DOCTYPE r [<!ENTITY a "b"><!-- c -->]>\n<!-- c -->\n<r a = "1" b="2">\n  <x/>\n  <y></y>\n</r>');
    const deep = await text(`${'<a>'.repeat(3000)}<b/>${'</a>'.repeat(3000)}`, 'xml');
    expect(deep.split('\n')).toHaveLength(6001);
  });

  it('keeps SQL placeholders in one piece', async () => {
    const flat = async (source: string, variant: string) => (await text(source, 'sql', { variant })).replace(/\s+/g, ' ');
    for (const { id } of getFormat('sql').variants!) {
      expect(await flat('select * from t where a = :id and b = %s and c = %(name)s', id)).toBe('SELECT * FROM t WHERE a = :id AND b = %s AND c = %(name)s');
      expect(await flat('select * from t where a = ${x.y} and b = 1', id)).toBe('SELECT * FROM t WHERE a = ${x.y} AND b = 1');
    }
    // "#" starts a comment in MySQL, MariaDB and BigQuery, so #{id} only works elsewhere.
    expect(await flat('select * from t where a = #{id} and b = 1', 'postgresql')).toBe('SELECT * FROM t WHERE a = #{id} AND b = 1');
    expect(await flat('select a::int, b[1:2], $1, 10 % size from t', 'postgresql')).toBe('SELECT a::int, b[1:2], $1, 10 % size FROM t');
    expect(await flat('select a:b.c from t', 'snowflake')).toContain('a:b.c');
  });

  it('keeps Jinja templates in SQL', async () => {
    // SQL Server reads {...} as a quoted name.
    for (const { id } of getFormat('sql').variants!.filter((item) => item.id !== 'transactsql')) {
      expect(await text("select * from {{ ref('x') }} where a = {{ b }}", 'sql', { variant: id })).toContain("{{ ref('x') }}");
    }
  });

  it('refuses YAML templates that formatting would break', async () => {
    await expect(run('a: 1\nkey: {{ .Values.x }}', 'yaml')).rejects.toMatchObject({ line: 2, column: 6 });
    const safe = 'a: "{{ x }}"\nrun: |\n  echo {{ y }} # {{ z }}\nb: text {{ x }}';
    expect(await text(safe, 'yaml')).toBe(safe);
  });

  it('refuses mysql client commands instead of breaking them', async () => {
    await expect(run('select 1;\nDELIMITER //\nselect 2//', 'sql', { variant: 'mysql' })).rejects.toMatchObject({ line: 2 });
  });

  it('reports positions from each engine', async () => {
    await expect(run('const a=;', 'javascript')).rejects.toMatchObject({ line: 1, column: 9 });
    await expect(run('select 1;\nselect [a]]', 'sql')).rejects.toMatchObject({ line: 2 });
  });

  it('treats whitespace-only input as empty', async () => {
    expect(await text('  \n ', 'json')).toBe('');
  });
});

describe('helpers', () => {
  it('recognizes file names', () => {
    expect(formatFromFilename('config.YML')).toEqual({ format: 'yaml', variant: null });
    expect(formatFromFilename('tsconfig.jsonc')).toEqual({ format: 'json', variant: 'jsonc' });
    expect(formatFromFilename('App.tsx')?.format).toBe('typescript');
    expect(formatFromFilename('notes.txt')).toBeNull();
    expect(formatFromFilename('a.constructor')).toBeNull();
  });

  it('keeps the name of an opened file for the download', () => {
    expect(downloadName(null, 'json')).toBe('beautified.json');
    expect(downloadName('App.tsx', 'typescript')).toBe('App.tsx');
    expect(downloadName('a.b.scss', 'css', 'scss')).toBe('a.b.scss');
    expect(downloadName('log.ndjson', 'json', 'jsonl')).toBe('log.ndjson');
    expect(downloadName('log.jsonl', 'json', 'json')).toBe('log.json');
    expect(downloadName('data.json', 'csv')).toBe('data.csv');
    expect(downloadName('.babelrc', 'json')).toBe('.babelrc.json');
  });

  it('detects legacy Korean text', () => {
    const eucKr = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]);
    expect(decodeBytes(eucKr, detectEncoding(eucKr))).toBe('한글');
    expect(detectEncoding(new TextEncoder().encode('한글'))).toBe('utf-8');
  });

  it('keeps highlighted lines balanced and escaped', () => {
    const lines = highlightLines('/* <b>\n x */\nconst a = 1;', 'javascript')!;
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line.split('<span').length).toBe(line.split('</span>').length);
    expect(lines.join('')).not.toContain('<b>');
  });

  it('adds no trailing commas to JSONC and no blank rows to CSV', async () => {
    expect(await text('{"a":1, // c\n"b":[1]}', 'json', { variant: 'jsonc' })).not.toMatch(/,\s*[}\]]/);
    expect(await text('[{"a":null},{"a":1}]', 'json', { action: 'to-csv' })).toBe('a\n""\n1');
  });

  it('aligns changed lines and can ignore key order', () => {
    const { rows, changes } = diffTexts({ value: 'a\nb\nc' }, { value: 'a\nx\ny\nc' }, false);
    expect(changes).toBe(1);
    expect(rows.map((row) => row.type)).toEqual(['same', 'changed', 'added', 'same']);
    expect(diffTexts({ value: '{"a":1,"b":2}' }, { value: '{"b":2,"a":1}' }, true).changes).toBe(0);
    expect(diffTexts({ value: '{"a":1.0}' }, { value: '{"a":1}' }, true).changes).toBe(1);
    const lines = { value: '{"a":1,"b":2}\n{"c":3}', lines: true };
    expect(diffTexts(lines, { value: '{"b":2,"a":1}\n{"c":3}', lines: true }, true).changes).toBe(0);
  });
});

describe('options', () => {
  it('indents with tabs where the format allows it', async () => {
    expect(await text('{"a":[1]}', 'json', { indent: 'tab' })).toBe('{\n\t"a": [\n\t\t1\n\t]\n}');
    expect(await text('<a><b/></a>', 'xml', { indent: 'tab' })).toBe('<a>\n\t<b/>\n</a>');
    expect(await text('if(a){b()}', 'javascript', { indent: 'tab' })).toContain('\n\tb();');
    expect(await text('select a from b', 'sql', { indent: 'tab' })).toBe('SELECT\n\ta\nFROM\n\tb');
    expect(await text('a:\n    b: 1', 'yaml', { indent: 'tab' })).toBe('a:\n  b: 1');
    expect(await text('{"a":{"b":1}}', 'json', { indent: 'tab', action: 'to-yaml' })).toBe('a:\n  b: 1');
    expect(await text('a: [1]', 'yaml', { indent: 'tab', action: 'to-json' })).toContain('\n\t"a"');
  });

  it('ignores stored preferences it does not know', () => {
    expect(parsePreferences('{"indent":"tab","width":81,"wrap":true,"sql":"nosql","toString":1}')).toEqual({ indent: 'tab', wrap: true });
    for (const broken of [null, '', 'null', '[1]', '{']) expect(parsePreferences(broken)).toEqual({});
  });

  it('wraps at the chosen width and keeps the chosen keyword case', async () => {
    const call = `call(${Array(9).fill('argument').join(', ')});`;
    expect(await text(call, 'javascript', { width: 80 })).toContain('\n');
    expect(await text(call, 'javascript', { width: 120 })).toBe(call);
    expect(await text('Select 1', 'sql', { keywordCase: 'lower' })).toBe('select\n  1');
    expect(await text('Select 1', 'sql', { keywordCase: 'preserve' })).toBe('Select\n  1');
  });
});

describe('Korean error messages', () => {
  it.each([
    ['{"a":}', 'json', {}], ['{"a":1,}', 'json', {}], ['{"a"', 'json', {}], ['[1 2]', 'json', {}], ['{a:1}', 'json', {}], ['1 2', 'json', {}],
    ['"a', 'json', {}], ['"\t"', 'json', {}], ['"\\x"', 'json', {}], ['"\\u12"', 'json', {}], ['['.repeat(3000), 'json', {}], ['/* x', 'json', { variant: 'jsonc' }],
    ['{"a":1,"a":2}', 'json', { action: 'to-yaml' }], ['{"a.b":1,"a":{"b":2}}', 'json', { action: 'to-csv' }],
    ['a: .inf', 'yaml', { action: 'to-json' }], ['a: &a [*a]', 'yaml', { action: 'to-json' }], ['? [a]\n: 1', 'yaml', { action: 'to-json' }],
    ['a: !!binary aGk=', 'yaml', { action: 'to-json' }], ['<<: 1', 'yaml', { action: 'to-json' }], ['a: 1\na: 2', 'yaml', { action: 'to-json' }],
    ['a,"b', 'csv', {}], ['"a"b,c', 'csv', {}], ['a: {{ b }}', 'yaml', {}], ['a: {{ b }}', 'yaml', { action: 'to-json' }], ['a: *b', 'yaml', { action: 'to-json' }], ['<a b=1/>', 'xml', {}], ['<a b="1" b="2"/>', 'xml', {}], ['<a b="1"c="2"/>', 'xml', {}], ['<a b/>', 'xml', {}], ['</a>', 'xml', {}],
    ['<a/> x', 'xml', {}], ['x', 'xml', {}], ['<!-- x -->', 'xml', {}], ['<a/><?xml version="1.0"?>', 'xml', {}], ['<div></b></div>', 'html', {}],
    ['<a><b></a>', 'xml', {}], ['<a/><b/>', 'xml', {}], ['select (', 'sql', {}], ['select [a]]', 'sql', {}], ['DELIMITER //', 'sql', {}], ['const a=;', 'javascript', {}],
  ] as [string, FormatId, Partial<FormatRequest>][])('translates the error for %j', async (source, format, options) => {
    const { message } = await run(source, format, options).then(() => { throw new TypeError('expected an error'); }, (error: Error) => error);
    expect(localizeError(message, 'en')).toBe(message);
    expect(localizeError(message, 'ko'), message).toMatch(/[가-힣]/);
  });
});

describe('search', () => {
  it('uses the singular for one', () => {
    expect([counted(1, 'lines'), counted(2, 'lines'), counted(1, '줄')]).toEqual(['1 line', '2 lines', '1 줄']);
  });

  it('finds every match with its position', () => {
    expect(findMatches('Ab\n\nxab ab', 'AB')).toEqual([{ line: 0, column: 0, length: 2 }, { line: 2, column: 1, length: 2 }, { line: 2, column: 4, length: 2 }]);
    // The lower case form of this letter is longer than the letter.
    expect(findMatches('İİ a.c abc', 'A.C')).toEqual([{ line: 0, column: 3, length: 3 }]);
    expect(findMatches('a-b [x]/', '-B [X]/')).toHaveLength(1);
    expect(findMatches('abc', '')).toEqual([]);
    expect(findMatches('a\n'.repeat(20_000), 'a')).toHaveLength(10_000);
  });
});
