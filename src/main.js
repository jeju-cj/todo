import { createStore } from './storage/store.js';
import { createSync } from './sync/engine.js';
import { startApp } from './ui/app.js';

let app;
const store = createStore(localStorage);
const sync = createSync({ store, onChange: () => app?.refresh() });
app = startApp({ store, sync });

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
