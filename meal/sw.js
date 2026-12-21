// iPhone／瀏覽器版：有網路就抓最新的並存一份，沒網路（或太慢）用存的。
const CACHE = 'meal-table';
const FILES = ['./', 'index.html', 'app.css', 'look.css', 'ios.css', 'webupd.js', 'ios.js', 'recipes.js', 'recipes2.js', 'recipes3.js',
  'week.js', 'app.js', 'menurem.js', 'textsize.js', 'pwa.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Gemini 連線不經過這裡
  const net = fetch(e.request).then(async r => {
    if (r.ok) await (await caches.open(CACHE)).put(e.request, r.clone());
    return r;
  });
  const saved = () => caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true }));
  const slow = new Promise(res => setTimeout(res, 3000)).then(saved).then(hit => hit || net);
  e.respondWith(Promise.race([net, slow]).catch(() => saved().then(hit => hit || Response.error())));
});
