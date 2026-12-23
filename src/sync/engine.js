// pull → merge → (올릴 것이 있으면) push. 한 번에 하나만 실행한다.
import { mergeDocs, purge } from '../core/merge.js';
import { SyncError } from './github.js';
import { remoteFor } from './remote.js';

const RETRIES = 3;

export function createSync({ store, fetchFn = (...a) => fetch(...a), now = () => Date.now(), delay = 1500, confirmDelay = 5000, onChange = () => {}, extras = null }) {
  let status = { kind: 'local', message: '' };
  let running = null;
  let again = false;
  let timer = null;

  const set = (kind, message = '') => { status = { kind, message }; onChange(); };

  async function pullMerge(cfg, useEtag) {
    const res = await remoteFor(cfg).pull(fetchFn, { ...cfg, etag: useEtag ? store.load(cfg.path).etag : null });
    if (res.type === 'unchanged') return;
    const state = store.load(cfg.path); // 요청 중에 생긴 수정을 놓치지 않도록 응답 뒤에 읽는다
    let ahead;
    if (res.type === 'missing') {
      Object.assign(state, { sha: null, etag: null });
      ahead = state.doc.items.map((t) => t.id);
    } else {
      const merged = mergeDocs(state.doc, res.doc, now());
      Object.assign(state, { doc: merged.doc, sha: res.sha, etag: res.etag });
      ahead = merged.ahead;
      // 원격에 이미 반영된 항목은 대기 목록에서 뺀다.
      state.pending = Object.fromEntries(Object.entries(state.pending).filter(([id]) => ahead.includes(id)));
    }
    for (const id of ahead) state.pending[id] ??= ++state.rev;
    store.save(state, cfg.path);
  }

  async function once() {
    const cfg = store.config();
    if (!cfg.token) return set('local');
    set('syncing');
    await extras?.before(cfg); // 첨부 파일을 먼저 올린다
    await pullMerge(cfg, true);
    for (let attempt = 0; ; attempt++) {
      const state = store.load(cfg.path);
      const count = Object.keys(state.pending).length;
      if (!count) break;
      const res = await remoteFor(cfg).push(fetchFn, {
        ...cfg,
        sha: state.sha,
        doc: { ...state.doc, updatedAt: now(), items: purge(state.doc.items, now()) },
        message: `todo: 앱에서 ${count}건 수정${cfg.device ? ` (${cfg.device})` : ''}`,
      });
      if (res.type === 'ok') {
        const latest = store.load(cfg.path);
        for (const [id, rev] of Object.entries(latest.pending)) if (rev <= state.rev) delete latest.pending[id];
        Object.assign(latest, { sha: res.sha, etag: null });
        store.save(latest, cfg.path);
        break;
      }
      if (attempt >= RETRIES) throw new SyncError('error', '저장 못 함: 충돌이 계속됩니다');
      await pullMerge(cfg, false);
    }
    await extras?.after(cfg); // 메모·설정·구글 일정, 지운 첨부
    const done = store.load(cfg.path);
    done.lastSync = now();
    store.save(done, cfg.path);
    set('ok');
    // 드라이브에 올린 메모·설정은 잠시 뒤 다시 읽어 확인한다.
    if (cfg.provider === 'google' && (Object.keys(store.box('memos', cfg.path).pending).length || store.box('settings', cfg.path).pending)) {
      clearTimeout(timer);
      timer = setTimeout(sync, confirmDelay);
    }
  }

  function sync() {
    clearTimeout(timer);
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        const used = store.config().token;
        try {
          await once();
        } catch (error) {
          set(error instanceof SyncError ? error.kind : 'error', error instanceof SyncError ? error.message : '저장 못 함');
          // 같은 토큰으로는 곧바로 다시 하지 않는다. 그 사이 다시 연결했으면 이어서 한다.
          if (store.config().token === used) again = false;
        }
      } while (again);
    })().finally(() => { running = null; });
    return running;
  }

  return {
    sync,
    status: () => status,
    // 수정이 이어지면 모아서 저장
    schedule() {
      clearTimeout(timer);
      if (store.config().token) timer = setTimeout(sync, delay);
    },
    // 주기 동기화. 토큰 문제면 사용자가 다시 입력할 때까지 쉰다.
    poll() { if (status.kind !== 'auth') return sync(); },
  };
}
