import { describe, expect, it } from 'vitest';
import { decodeBytes, detectEncoding } from './encoding';
import { defaultVariant, formatFromFilename, formats, getFormat, type FormatId } from './formats';
import { formatSource, type FormatRequest } from './formatter';
import { highlightLines } from './highlight';
import { jsonPath, parseJson, printJson } from './json';
import { diffTexts } from './lineDiff';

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

  it('rejects YAML that JSON cannot represent or that refers to itself', async () => {
    await expect(run('a: .inf', 'yaml', { action: 'to-json' })).rejects.toThrow('infinity');
    await expect(run('a: &a [*a]', 'yaml', { action: 'to-json' })).rejects.toThrow();
    await expect(run('a: [1\nb: 2', 'yaml', { action: 'to-json' })).rejects.toMatchObject({ line: 2 });
  });

  it('flattens JSON into CSV', async () => {
    expect(await text('[{"id":1.0,"u":{"n":"A, \\"B\\""}},{"id":2,"tags":[1,2],"x":null}]', 'json', { action: 'to-csv' }))
      .toBe('id,u.n,tags,x\n1.0,"A, ""B""",,\n2,,"[1,2]",');
    await expect(run('[{"a.b":1,"a":{"b":2}}]', 'json', { action: 'to-csv' })).rejects.toThrow('a.b');
  });
});

describe('other formats', () => {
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
    const { rows, changes } = diffTexts('a\nb\nc', 'a\nx\ny\nc', false);
    expect(changes).toBe(1);
    expect(rows.map((row) => row.type)).toEqual(['same', 'changed', 'added', 'same']);
    expect(diffTexts('{"a":1,"b":2}', '{"b":2,"a":1}', true).changes).toBe(0);
    expect(diffTexts('{"a":1.0}', '{"a":1}', true).changes).toBe(1);
  });
});
