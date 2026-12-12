/* 아카이브 서비스 워커 — 앱 껍데기는 캐시, 데이터는 최신 우선(실패 시 캐시) */
const VERSION = 'archive-v2.2.18';   // 캐시 이름(CACHE_NAME) — 앱을 고칠 때마다 올린다
const SHELL = [
  './',
  'index.html',
  'style.css',
  'ledger-core.js',
  'data/nijisanji-livers.json',
  'app.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION)
      // HTTP 캐시(max-age)에 걸린 옛 파일이 아니라 항상 서버에서 새로 받아 캐시한다
      .then(cache => cache.addAll(SHELL.map(u => new Request(u, {cache: 'reload'}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isData(url) {
  return url.pathname.includes('/data/');
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;  // 썸네일(i.ytimg.com)은 브라우저 캐시에 맡긴다

  if (isData(url)) {
    // 데이터: 네트워크 우선, 실패하면 캐시
    // HTTP 캐시(max-age)에 걸린 옛 data/*.json 이 남지 않게 no-store 로 매번 서버에서 받는다 (v2.2.18)
    event.respondWith(
      fetch(new Request(req, {cache: 'no-store'}))
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then(cache => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then(hit => hit || Response.error()))
    );
    return;
  }

  // 앱 껍데기: 네트워크 우선 + 실패 시 캐시 (새 버전 배포 시 즉시 반영)
  event.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then(cache => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || Response.error()))
  );
});
