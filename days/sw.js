/* 小日子 service worker：讓沒網路也能打開。只快取 App 自己的檔案，不碰紀錄（紀錄在 IndexedDB）。
 * 改版時把 VERSION 改掉：新版會先把所有檔案下載完整，才換掉舊版，下載失敗就繼續用舊版。 */
'use strict';
var VERSION = '1.1.0';
var PREFIX = 'xiaorizi-';
var CACHE = PREFIX + VERSION;
var FILES = [
  './',
  './index.html',
  './cloud.js',
  './app.js',
  './style.css',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // cache: 'reload' 避開瀏覽器自己的快取，確定拿到新版
      return cache.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      if (req.mode === 'navigate') {
        return cache.match('./index.html').then(function (hit) {
          return hit || fetch(req);
        });
      }
      return cache.match(req, { ignoreSearch: true }).then(function (hit) {
        if (hit) return hit;
        return fetch(req);
      });
    }).catch(function () {
      if (req.mode === 'navigate') {
        return caches.match('./index.html').then(function (hit) {
          return hit || new Response('目前沒有網路，請連上網路後再打開一次。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        });
      }
      return new Response('', { status: 504 });
    })
  );
});
