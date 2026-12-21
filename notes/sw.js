// iPhone／瀏覽器版：把畫面檔案存在手機，沒網路也能打開。改版時 VERSION 會跟著改（tools/release.mjs）。
const VERSION = '1.3.0';
const CACHE = 'reading-notes-' + VERSION;
const FILES = ['./', 'index.html', 'app.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'js/main.js', 'js/db.js', 'js/util.js', 'js/platform.js', 'js/ai.js', 'js/srs.js', 'js/zip.js', 'js/backup.js', 'js/capture.js',
  'js/record.js', 'js/importfiles.js', 'js/gdrive.js', 'js/sync.js', 'js/sync-config.js', 'js/exams.js', 'js/welcome.js', 'js/annotate.js', 'js/ui.js', 'js/views.js', 'js/views2.js', 'js/version.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('reading-notes-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // Gemini 等外部連線不經過這裡
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request))));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
