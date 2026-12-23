import { describe, expect, it } from 'vitest';
import { detectFormat, suggestFormat } from './detect';
import { formats } from './formats';

describe('format detection', () => {
  it.each(formats.map((item) => [item.id, item.sample] as const))('recognizes the %s sample', (id, sample) => {
    expect(detectFormat(sample)?.format).toBe(id);
  });

  it.each([
    ['{"a":1}\n{"a":2}', 'json', 'jsonl'],
    ['{"a":1, // note\n}', 'json', 'jsonc'],
    ['{"a": oops}', 'json', 'json'],
    ['[1, 2', 'json', 'json'],
    ['# comment\nversion: "3"\nservices:\n  web:\n    image: nginx\n    ports:\n      - "80:80"', 'yaml', null],
    ['---\ntitle: Post\n---\n\n# Hello\n\nText', 'markdown', null],
    ['Some text\n\n## Usage\n\n- one\n- two', 'markdown', null],
    ['<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', 'xml', null],
    ['<!-- x -->\n<div class="a">b</div>', 'html', null],
    ['-- report\nSELECT * FROM users', 'sql', null],
    ['with x as (select 1) select * from x', 'sql', null],
    ['$c: red;\n.a { color: $c; }', 'css', 'scss'],
    ['@c: red;\n.a { color: @c; }', 'css', 'less'],
    ['@media print { .a { color: red } }', 'css', 'css'],
    ["import x from 'y';\nx();", 'javascript', null],
    ['// a\nexport function f(a: string): void {}', 'typescript', null],
  ])('reads %j', (text, format, variant) => {
    expect(detectFormat(text)).toEqual({ format, variant });
  });

  it.each(['', 'hello world', 'Dear team,\nplease select a date from the list.', '12345', 'Note: call me', '{ not json }', 'a,b,c\n1,2,3', 'https://example.com/a?b=c',
    'class A {\n  int x;\n}', 'func main() {\n  x := 1\n}', 'package main\n\nfunc main() {}', '#include <a.h>\nint main() { return 0; }', 'def f():\n  pass', '- one\n- two: x'])('stays silent for %j', (text) => {
    expect(detectFormat(text)).toBeNull();
  });

  it('does not suggest a format that adds nothing', () => {
    expect(suggestFormat('const a = 1;', 'typescript', '')).toBeNull();
    expect(suggestFormat('.a{color:red}', 'css', 'scss')).toBeNull();
    expect(suggestFormat('{"a":1}', 'yaml', '')).toBeNull();
    expect(suggestFormat('<a><b/></a>', 'html', '')).toBeNull();
    expect(suggestFormat('{"a":1}\n{"a":2}', 'json', 'json')).toEqual({ format: 'json', variant: 'jsonl' });
    expect(suggestFormat('a: 1\nb: 2', 'json', 'json')).toEqual({ format: 'yaml', variant: null });
  });

  it('does not mistake JSON Lines for JSON', () => {
    const lines = '{"a":1,"b":"some text"}\n';
    for (const text of ['{"a":1}', lines.repeat(3), lines.repeat(9000), '{"a":1}\n{"a":}']) expect(suggestFormat(text, 'json', 'jsonl')).toBeNull();
    expect(suggestFormat('{\n  "a": 1\n}', 'json', 'jsonl')).toEqual({ format: 'json', variant: 'json' });
  });

  it('answers quickly for long input', () => {
    const start = performance.now();
    for (const unit of ['a ', '<a ', 'select ', '.a{', '/*', '-- x\n', '$a:b;', 'a: b\n', '"', '[a](', 'export type X<']) detectFormat(unit.repeat(200_000));
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
