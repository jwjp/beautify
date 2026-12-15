// Template for dist/sw.js. scripts/postbuild.mjs fills in the version and the file list.
// A new version waits until every open tab is closed, so a running page never loses its own files.
const PREFIX = 'beautify-';
const CACHE = `${PREFIX}__VERSION__`;
const FILES = __FILES__;
const scope = self.registration.scope;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(new URL(file, scope), { cache: 'no-cache' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key)))));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const cached = (target = request) => caches.open(CACHE).then((cache) => cache.match(target, { ignoreSearch: true, ignoreVary: true }));
  // Pages come from the network first so updates appear at once; hashed files come from the cache first.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await cached()) ?? (await cached(scope)) ?? Response.error()));
  } else {
    event.respondWith(cached().then((hit) => hit ?? fetch(request)));
  }
});
