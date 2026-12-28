// 앱 파일만 캐시한다(api.github.com 요청은 건드리지 않는다). 네트워크 우선이라 새 버전이 바로 반영된다.
// 앱 파일을 바꿔 배포할 때 VERSION을 올린다.
const VERSION = 'todo-shell-v47';
const SHELL = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
  './src/main.js',
  './src/core/dates.js', './src/core/recurrence.js', './src/core/items.js', './src/core/filters.js', './src/core/merge.js',
  './src/storage/store.js', './src/sync/github.js', './src/sync/engine.js',
  './src/ui/app.js', './src/ui/dom.js', './src/ui/format.js', './src/ui/memo.js', './src/ui/attach.js', './src/ui/files.js',
  './src/core/attach.js', './src/core/companion.js', './src/core/gcal.js', './src/core/holidays.js', './src/core/memos.js', './src/core/backup.js',
  './src/storage/blobs.js', './src/sync/extras.js',
  './src/sync/google-auth.js', './src/sync/drive.js', './src/sync/remote.js', './src/sync/connect.js', './src/ui/google-link.js', './src/core/quotes.js', './src/core/history.js', './src/ui/print.js',
  './src/core/expand.js', './src/core/reopen.js', './src/ui/weekbox.js',
  './src/ui/back.js', './src/ui/motion.js', './src/ui/panels.js',
  './src/ui/clockwx.js',
  './fonts/myeongjo.woff2',
  './src/theme-boot.js', './src/core/splash.js', './src/ui/splash.js', './src/ui/themepicker.js',
];
const SHELL_URLS = new Set(SHELL.map((p) => new URL(p, self.location).href));

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(SHELL.map((p) => new Request(p, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('todo-shell-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = e.request.url.split('#')[0]; // 안드로이드 앱이 붙이는 #add는 같은 파일이다
  if (e.request.method !== 'GET' || !SHELL_URLS.has(url)) return;
  e.respondWith(fetch(url, { cache: 'no-cache' }).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(VERSION).then((c) => c.put(e.request, copy)));
    }
    return res;
  }).catch(() => caches.match(url)));
});
