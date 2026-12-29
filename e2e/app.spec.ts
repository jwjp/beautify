import { readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';

// Every test also fails on page errors, hydration mismatches and content security policy violations.
const test = base.extend<{ problems: string[] }>({
  problems: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
    await use(problems);
    expect(problems).toEqual([]);
  }, { auto: true }],
});

const input = (page: Page) => page.getByRole('textbox', { name: 'Input' });
const output = (page: Page) => page.locator('.output-body');
const run = (page: Page) => page.getByRole('button', { name: 'Beautify' }).click();
/** Sets a large value directly; simulated typing of megabytes is slow in the browser itself. */
const setLarge = (page: Page, text: string) => input(page).evaluate((element, value) => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}, text);
const domSize = (page: Page) => page.evaluate(() => document.querySelectorAll('*').length);

function records(kilobytes: number): string {
  const row = '{"id":1,"name":"some name","tags":["a","b"],"nested":{"x":1.5,"ok":true}}';
  return `[${Array(Math.floor((kilobytes * 1024) / (row.length + 1))).fill(row).join(',')}]`;
}

test('keeps JSON values, warns about duplicates and applies options at once', async ({ page }) => {
  await page.goto('');
  await input(page).fill('{"b":12345678901234567890,"a":1.0,"a":2}');
  await run(page);
  await expect(output(page)).toContainText('"b": 12345678901234567890');
  await expect(output(page)).toContainText('"a": 1.0');
  await expect(page.getByText('Duplicate keys were found')).toBeVisible();
  await page.getByLabel('Indent').selectOption('4');
  await expect(output(page).locator('.code-line').nth(1).locator('code')).toHaveText('    "b": 12345678901234567890,');
  await page.getByLabel('Sort keys').check();
  await expect(output(page).locator('.code-line').nth(1)).toContainText('"a": 1.0');
  await page.getByRole('button', { name: 'Minify' }).click();
  await expect(output(page)).toContainText('{"a":1.0,"a":2,"b":12345678901234567890}');
});

test('stays responsive with 2 MB of JSON', async ({ page }) => {
  await page.goto('');
  await setLarge(page, records(1900));
  await run(page);
  await expect(page.locator('.status.success')).toBeVisible({ timeout: 10_000 });
  await expect(output(page).locator('.code-line').first()).toBeVisible();
  expect(await domSize(page)).toBeLessThan(3000);
  await output(page).locator('.code-output').evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(output(page).locator('.code-line').last().locator('code')).toHaveText(']');

  await page.getByRole('button', { name: 'Tree', exact: true }).click();
  await expect(page.locator('.tree-row').first()).toBeVisible({ timeout: 10_000 });
  expect(await domSize(page)).toBeLessThan(3000);
});

test('keeps text entered before the page has loaded', async ({ page }) => {
  // The script is held back until the text is in, however slow the browser is.
  let release = () => {};
  const typed = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/assets/*.js', async (route) => { await typed; await route.continue(); });
  await page.goto('json/', { waitUntil: 'commit' });
  await input(page).fill('{"early":1}');
  release();
  await expect(output(page).locator('.empty-output')).toBeVisible();
  await expect(input(page)).toHaveValue('{"early":1}');
  await run(page);
  await expect(output(page)).toContainText('"early": 1');
});

test('shows very long results up to the display limit', async ({ page }) => {
  await page.goto('json/');
  await setLarge(page, `[${Array(800_000).fill('1').join(',')}]`);
  await run(page);
  await expect(page.getByText('Only the first 700,000 lines')).toBeVisible({ timeout: 20_000 });
  await output(page).locator('.code-output').evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(output(page).locator('.code-line').last()).toHaveAttribute('data-line', '700000');
});

test('searches the JSON tree and copies a path', async ({ page, context, browserName }) => {
  // Only Chromium lets a test read the clipboard.
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('json/');
  await page.getByRole('button', { name: 'Tree', exact: true }).click();
  await page.getByRole('button', { name: 'Collapse all' }).click();
  await expect(page.locator('.tree-row')).toHaveCount(1);
  await page.getByLabel('Search keys and values').fill('developer');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tree-row.selected')).toContainText('"developer"');
  await expect(page.locator('.tree-selection code')).toHaveText('$.contributors[1].role');
  await page.getByRole('button', { name: 'Copy path' }).click();
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('$.contributors[1].role');
});

test('uses the selected SQL dialect', async ({ page }) => {
  await page.goto('sql/');
  await input(page).fill("select a::jsonb->>'k' from t");
  await run(page);
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Type').selectOption('postgresql');
  await expect(output(page)).toContainText("a::jsonb ->> 'k'");
});

test('shows where an error is and lets the keyboard leave the input', async ({ page }) => {
  await page.goto('json/');
  await input(page).fill('{\n  "a": 1,\n  "b":\n}');
  await run(page);
  await expect(page.getByRole('alert')).toContainText('Line 4, column 1');
  await page.getByRole('button', { name: 'Show in input' }).click();
  expect(await input(page).evaluate((element: HTMLTextAreaElement) => element.value.slice(element.selectionStart, element.selectionEnd))).toBe('}');
  await page.keyboard.press('Tab');
  await expect(input(page)).not.toBeFocused();
});

test('converts and downloads CSV', async ({ page }) => {
  await page.goto('json/');
  await input(page).fill('[{"id":1,"user":{"name":"민"}}]');
  await page.getByRole('button', { name: 'To CSV' }).click();
  await expect(output(page)).toContainText('id,user.name');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()]);
  expect(download.suggestedFilename()).toBe('beautified.csv');
  expect(readFileSync(await download.path(), 'utf8')).toBe('\ufeffid,user.name\n1,민');
});

test('opens files by type and recovers legacy Korean text', async ({ page }) => {
  await page.goto('');
  await page.locator('input[type=file]').setInputFiles({ name: 'note.md', mimeType: 'text/markdown', buffer: Buffer.from([0xc7, 0xd1, 0xb1, 0xdb]) });
  await expect(input(page)).toHaveValue('한글');
  await expect(page).toHaveURL(/\/markdown\/$/);
  await expect(page.getByLabel('Encoding')).toHaveValue('euc-kr');
  await page.locator('input[type=file]').setInputFiles({ name: 'style.scss', mimeType: 'text/plain', buffer: Buffer.from('.a{// note\n.b{color:red}}') });
  await expect(page.getByLabel('Type')).toHaveValue('scss');
  await run(page);
  await expect(output(page)).toContainText('color: red;');
});

test('finds differences and can ignore key order', async ({ page }) => {
  await page.goto('json/');
  for (const text of ['{"a":1,"b":2}', '{"b":2,"a":1}']) {
    await input(page).fill(text);
    await run(page);
    await page.getByRole('button', { name: 'Add to compare' }).click();
  }
  await page.getByRole('button', { name: 'Differences' }).click();
  await expect(page.locator('.diff-bar')).toContainText(/[1-9] change/);
  await page.getByLabel('Ignore key order').check();
  await expect(page.locator('.diff-bar')).toContainText('No differences');
});

test('applies tabs, line width and keyword case', async ({ page }) => {
  await page.goto('javascript/');
  await input(page).fill(`call(${Array(9).fill('argument').join(', ')});`);
  await run(page);
  await expect(output(page).locator('.code-line')).toHaveCount(11);
  await page.getByLabel('Indent').selectOption('tab');
  await expect(output(page).locator('.code-line').nth(1).locator('code')).toHaveText('\targument,');
  await page.getByLabel('Line width').selectOption('120');
  await expect(output(page).locator('.code-line')).toHaveCount(1);
  await page.goto('sql/');
  await run(page);
  await expect(output(page)).toContainText('SELECT');
  await page.getByLabel('Keywords').selectOption('lower');
  await expect(output(page)).toContainText('select');
});

test('finds text in a long result', async ({ page }) => {
  await page.goto('json/');
  await setLarge(page, JSON.stringify(Array.from({ length: 5000 }, (_, i) => `item ${i}`)));
  await run(page);
  const find = page.getByLabel('Find in result');
  await find.fill('ITEM 4321');
  await expect(output(page).locator('.code-line.found')).toContainText('"item 4321"');
  await expect(output(page).locator('.code-line.found')).toBeInViewport();
  await find.fill('item 499');
  await expect(page.locator('.code-find [role=status]')).toHaveText('1/11');
  await find.press('Shift+Enter');
  await expect(output(page).locator('.code-line.found')).toContainText('"item 4999"');
  // A match far to the right of a single long line is scrolled into view as well.
  await page.getByRole('button', { name: 'Minify' }).click();
  await expect(output(page).locator('.code-line')).toHaveCount(1);
  await expect.poll(() => output(page).locator('.code-output').evaluate((element) => element.scrollLeft)).toBeGreaterThan(1000);
});

test('moves through the JSON tree with the keyboard', async ({ page }) => {
  await page.goto('json/');
  await page.getByRole('button', { name: 'Tree', exact: true }).click();
  await page.locator('.tree-scroll').focus();
  const path = page.locator('.tree-selection code');
  for (const [key, expected] of [
    ['ArrowDown', '$'], ['ArrowDown', '$.project'], ['End', '$.contributors[1].role'], ['ArrowLeft', '$.contributors[1]'], ['ArrowLeft', '$.contributors[1]'],
    ['ArrowDown', '$.contributors[1]'], ['ArrowRight', '$.contributors[1]'], ['ArrowRight', '$.contributors[1].name'], ['Home', '$'],
  ]) {
    await page.keyboard.press(key);
    await expect(path).toHaveText(expected);
  }
  await expect(page.locator('.tree-row.selected .tree-label')).toBeFocused();
});

test('explains errors in Korean', async ({ page }) => {
  await page.goto('ko/json/');
  await page.getByRole('textbox', { name: '입력' }).fill('{"a":1,}');
  await page.getByRole('button', { name: '보기 좋게 정리' }).click();
  await expect(page.getByRole('alert')).toContainText('마지막 항목 뒤에는 쉼표를 쓸 수 없습니다');
});

test('suggests the format of pasted text and formats it', async ({ page }) => {
  await page.goto('json/');
  await expect(page.locator('.hint-banner')).toHaveCount(0);
  await input(page).fill('name: demo\nitems: [1,   2]');
  await expect(page.locator('.hint-banner')).toContainText('This looks like YAML');
  await page.getByRole('button', { name: 'Switch and format' }).click();
  await expect(page).toHaveURL(/\/yaml\/$/);
  await expect(output(page)).toContainText('items: [1, 2]');
  await expect(page.locator('.hint-banner')).toHaveCount(0);
});

test('compares the raw input with the result and marks changed words', async ({ page }) => {
  await page.goto('json/');
  for (const text of ['{\n  "name": "old value"\n}', '{\n  "name": "new value"\n}']) {
    await input(page).fill(text);
    await page.getByRole('button', { name: 'Pin input' }).click();
  }
  await expect(page.getByLabel('Rename result').first()).toHaveValue('JSON input 1');
  await page.getByRole('button', { name: 'Differences' }).click();
  await expect(page.locator('.diff-cell.removed mark')).toHaveText('old');
  await expect(page.locator('.diff-cell.added mark')).toHaveText('new');
});

test('ignores key order in minified JSON Lines', async ({ page }) => {
  await page.goto('json/');
  await page.getByLabel('Type').selectOption('jsonl');
  for (const text of ['{"a":1,"b":2}\n{"c":3}', '{"b":2,"a":1}\n{"c":3}']) {
    await input(page).fill(text);
    await page.getByRole('button', { name: 'Minify' }).click();
    await page.getByRole('button', { name: 'Add to compare' }).click();
  }
  await page.getByRole('button', { name: 'Differences' }).click();
  await page.getByLabel('Ignore key order').check();
  await expect(page.locator('.diff-bar')).toContainText('No differences');
});

test('cancels long work', async ({ page }) => {
  await page.goto('javascript/');
  await setLarge(page, Array.from({ length: 30_000 }, (_, i) => `function f${i}(a,b){if(a>b){return a*${i}}else{return [a,b].map(x=>x+1)}}`).join('\n'));
  await run(page);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Beautify' })).toBeEnabled();
  await input(page).fill('const a={b:1}');
  await run(page);
  await expect(output(page)).toContainText('const a = { b: 1 };');
});

test('accepts files dropped anywhere and leaves dragged text to the browser', async ({ page }) => {
  await page.goto('json/');
  const drop = (selector: string, kind: 'file' | 'text') => page.evaluate(([target, type]) => {
    const data = new DataTransfer();
    if (type === 'file') data.items.add(new File(['a: 1'], 'dropped.yml'));
    else data.setData('text/plain', 'hello');
    const event = new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true });
    document.querySelector(target)!.dispatchEvent(event);
    return event.defaultPrevented;
  }, [selector, kind] as const);
  expect(await drop('textarea', 'text')).toBe(false);
  expect(await drop('footer', 'file')).toBe(true);
  await expect(input(page)).toHaveValue('a: 1');
  await expect(page).toHaveURL(/\/yaml\/$/);
});

test('brings the input back with undo after Clear and Load example', async ({ page }) => {
  await page.goto('json/');
  await input(page).fill('{"important":1}');
  for (const button of ['Clear', 'Load example']) {
    await page.getByRole('button', { name: button }).click();
    await expect(input(page)).not.toHaveValue('{"important":1}');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(input(page)).toHaveValue('{"important":1}');
  }
  await run(page);
  await expect(output(page)).toContainText('"important": 1');
});

test('keeps the file name and warns about YAML tags', async ({ page }) => {
  await page.goto('');
  const open = (name: string, text: string) => page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  const download = async () => (await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()]))[0].suggestedFilename();
  await open('App.tsx', 'const a=<b>x</b>');
  await run(page);
  await expect(page.locator('.status.success')).toBeVisible();
  expect(await download()).toBe('App.tsx');
  await open('stack.yml', 'Bucket: !Ref Name');
  await page.getByRole('button', { name: 'To JSON' }).click();
  await expect(page.getByText('!Ref (Line 1)')).toBeVisible();
  expect(await download()).toBe('stack.json');
});

test('converts CSV and points out uneven rows', async ({ page }) => {
  await page.goto('json/');
  await input(page).fill('id,name,zip\n1,Kim,007\n2,Lee');
  await expect(page.locator('.hint-banner')).toHaveCount(0);
  await input(page).fill('id,name,zip\n1,Kim,007\n2,Lee,010');
  await page.getByRole('button', { name: 'Switch and format' }).click();
  await expect(page).toHaveURL(/\/csv\/$/);
  await expect(output(page)).toContainText('1,Kim,007');
  await page.getByRole('button', { name: 'To JSON' }).click();
  await expect(output(page)).toContainText('"zip": "007"');
  await input(page).fill('id,name\n1');
  await page.getByRole('button', { name: 'To Markdown' }).click();
  await expect(output(page)).toContainText('| 1   |');
  await expect(page.getByText('as many values as the header: Line 2')).toBeVisible();
});

test('shows CSV as a table', async ({ page }) => {
  await page.goto('csv/');
  await setLarge(page, `${Array.from({ length: 300 }, (_, i) => `c${i}`).join(',')}\n${Array.from({ length: 5000 }, (_, i) => `r${i}${',x'.repeat(299)}`).join('\n')}\nlast`);
  await run(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const scroll = page.locator('.csv-scroll');
  await expect(page.getByRole('columnheader', { name: 'c0', exact: true })).toBeVisible();
  expect(await domSize(page)).toBeLessThan(3000);
  await scroll.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(page.getByRole('cell', { name: 'last' })).toBeInViewport();
  await expect(page.getByRole('columnheader', { name: 'c0', exact: true })).toBeInViewport();
  await expect(page.locator('.csv-row .missing').first()).toBeVisible();
  await scroll.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
  await expect(page.getByRole('columnheader', { name: 'c299' })).toBeInViewport();
});

test('remembers layout options but not the text', async ({ page }) => {
  await page.goto('sql/');
  await page.getByLabel('Type').selectOption('mysql');
  await page.getByLabel('Indent').selectOption('4');
  await page.getByLabel('Keywords').selectOption('lower');
  await input(page).fill('select 1');
  await page.goto('sql/');
  await expect(page.getByLabel('Type')).toHaveValue('mysql');
  await expect(page.getByLabel('Keywords')).toHaveValue('lower');
  await expect(input(page)).not.toHaveValue('select 1');
  await page.goto('json/');
  await expect(output(page).locator('.code-line').nth(1).locator('code')).toHaveText('    "project": "beautify",');
});

test('follows the system theme and remembers another choice', async ({ page }) => {
  const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('');
  const light = await background();
  await page.emulateMedia({ colorScheme: 'dark' });
  const dark = await background();
  expect(light).not.toBe(dark);
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  expect(await background()).toBe(light);
  await page.goto('json/');
  expect(await background()).toBe(light);
  await page.getByRole('button', { name: 'Switch between light and dark' }).click();
  expect(await background()).toBe(dark);
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await background()).toBe(light);
});

test('has a static page for every format and language', async ({ page, request, browser }) => {
  const html = await (await request.get('ko/sql/')).text();
  expect(html).toContain('<html lang="ko">');
  expect(html).toContain('<link rel="canonical" href="https://jiwon.io/beautify/ko/sql/" />');
  expect(html).toContain('SQL 포매터 안내');
  await page.goto('ko/sql/');
  await page.getByRole('link', { name: 'YAML', exact: true }).click();
  await expect(page).toHaveURL(/\/ko\/yaml\/$/);
  await expect(page).toHaveTitle(/YAML 포매터/);
  await page.getByRole('link', { name: 'EN', exact: true }).click();
  await expect(page).toHaveURL(/\/beautify\/yaml\/$/);

  const plain = await browser.newContext({ javaScriptEnabled: false });
  const page2 = await plain.newPage();
  await page2.goto('http://127.0.0.1:4173/beautify/xml/');
  await expect(page2.getByRole('heading', { level: 1 })).toContainText('XML formatter');
  await plain.close();
});

test('has a page for every conversion', async ({ page, request }) => {
  const html = await (await request.get('ko/csv-to-json/')).text();
  expect(html).toContain('<link rel="canonical" href="https://jiwon.io/beautify/ko/csv-to-json/" />');
  expect(await (await request.get('sitemap.xml')).text()).toContain('/beautify/json-to-csv/<');
  await page.goto('yaml-to-json/');
  await input(page).fill('a: 1');
  await input(page).press('ControlOrMeta+Enter');
  await expect(output(page)).toContainText('"a": 1');
  await page.getByRole('link', { name: 'JSON → CSV' }).click();
  await expect(page).toHaveURL(/\/json-to-csv\/$/);
  await expect(page).toHaveTitle(/^JSON to CSV Converter/);
  await page.getByRole('link', { name: '한국어' }).click();
  await expect(page).toHaveURL(/\/ko\/json-to-csv\/$/);
  await page.getByRole('textbox', { name: '입력' }).fill('[{"a":1}]');
  await page.getByRole('button', { name: 'CSV로 변환' }).click();
  await expect(output(page).locator('.code-line')).toHaveCount(2);
  await page.getByRole('link', { name: 'JSON', exact: true }).click();
  await expect(page).toHaveURL(/\/ko\/json\/$/);
  await expect(page.getByRole('textbox', { name: '입력' })).toHaveValue('[{"a":1}]');
});

test('remembers Korean on the home page only', async ({ page }) => {
  await page.goto('');
  await page.getByRole('link', { name: '한국어' }).click();
  await page.goto('');
  await expect(page).toHaveURL(/\/beautify\/ko\/$/);
  await page.goto('sql/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('works offline after the first visit', async ({ page, context }) => {
  await page.goto('');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.goto('sql/');
  await run(page);
  await expect(output(page)).toContainText('SELECT');
  await page.goto('markdown/');
  await run(page);
  await expect(output(page)).toContainText('# Beautify');
});

test('blocks requests from page scripts', async ({ page, problems }) => {
  await page.goto('');
  expect(await page.evaluate(() => new Promise((resolve) => {
    document.addEventListener('securitypolicyviolation', (event) => resolve(event.effectiveDirective));
    fetch('https://example.com/').then(() => resolve('sent'), () => { /* wait for the event */ });
  }))).toBe('connect-src');
  problems.length = 0;
});

test('shows the editor on the first phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('');
  expect((await input(page).boundingBox())!.y).toBeLessThan(480);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.goto('csv/');
  await expect(page.getByRole('link', { name: 'CSV', exact: true })).toBeInViewport({ ratio: 1 });
});
