// Writes one static page per route, the sitemap and the service worker into dist/.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const project = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(project, 'dist');
const site = 'https://jiwon.io/beautify/';
const { render, pageMeta, routePath, routes } = await import(pathToFileURL(join(project, 'dist-ssr/prerender.js')).href);

// Everything is bundled, so the page never needs to contact another origin or send a request from script.
const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "worker-src 'self'",
  "manifest-src 'self'", "connect-src 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'",
].join('; ');

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const template = readFileSync(join(dist, 'index.html'), 'utf8');

function replaceOnce(html, search, value) {
  if (html.split(search).length !== 2) throw new Error(`Expected exactly one ${search} in index.html`);
  return html.replace(search, () => value);
}

for (const route of routes) {
  const { title, description } = pageMeta(route);
  const url = site + routePath(route);
  const alternate = (locale) => site + routePath({ ...route, locale });
  const body = render(route);
  if (/\sstyle="/.test(body)) throw new Error(`Inline style in ${url} would be blocked by the content security policy`);
  const head = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" hreflang="en" href="${alternate('en')}" />`,
    `<link rel="alternate" hreflang="ko" href="${alternate('ko')}" />`,
    `<link rel="alternate" hreflang="x-default" href="${alternate('en')}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:image" content="${site}og-image.png" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ].join('\n    ');
  let html = replaceOnce(template, '<html lang="en">', `<html lang="${route.locale}">`);
  html = replaceOnce(html, '<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
  html = replaceOnce(html, '<title>Beautify</title>', head);
  html = replaceOnce(html, '<div id="root"></div>', `<div id="root">${body}</div>`);
  const file = join(dist, routePath(route), 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

writeFileSync(join(dist, 'sitemap.xml'), [
  '<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...routes.map((route) => `  <url><loc>${site}${routePath(route)}</loc></url>`), '</urlset>', '',
].join('\n'));

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  .filter((file) => !['sw.js', 'sitemap.xml', 'og-image.png'].includes(file))
  .sort();
const version = createHash('sha256');
for (const file of files) version.update(file).update(readFileSync(join(dist, file)));
const worker = readFileSync(join(project, 'scripts/sw.js'), 'utf8')
  .replace('__VERSION__', version.digest('hex').slice(0, 12))
  .replace('__FILES__', JSON.stringify(files.map((file) => file.replace(/(^|\/)index\.html$/, '$1'))));
writeFileSync(join(dist, 'sw.js'), worker);
rmSync(join(project, 'dist-ssr'), { recursive: true });
console.log(`Wrote ${routes.length} pages and a service worker with ${files.length} files.`);
