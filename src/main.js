import { createBlobs } from './storage/blobs.js';
import { createStore } from './storage/store.js';
import { createSync } from './sync/engine.js';
import { createExtras } from './sync/extras.js';
import { startApp } from './ui/app.js';
import { finishSignIn, renewIfExpired, takeReturn } from './ui/google-link.js';
import { startSplash } from './ui/splash.js';

let app;
const store = createStore(localStorage);
const blobs = createBlobs();
const back = takeReturn(); // 앱이 주소와 방문 기록을 쓰기 전에
const extras = createExtras({ store, blobs, onChange: () => app?.refresh(), onError: (message) => app?.notify(message) });
const sync = createSync({ store, extras, onChange: () => app?.refresh() });
app = startApp({ store, sync, blobs, extras });
startSplash({ quoteOn: store.quoteOn() });
if (back) finishSignIn({ store, blobs, sync, app }, back);
else sync.sync().then(() => renewIfExpired(store, { status: sync.status().kind, busy: app.busy() }));

// 새 버전이 설치되면 입력 중이 아닐 때 다시 연다.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !app.busy()) location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((registration) => {
    addEventListener('visibilitychange', () => registration.update().catch(() => {}));
  }).catch(() => {});
}
