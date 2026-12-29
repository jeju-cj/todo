// todos.json 밖의 것: memos.json, settings.json, gcal.json·english.json·chinese.json(읽기만), 첨부 파일.
import { isFilePath, liveAttachments } from '../core/attach.js';
import { companion } from '../core/companion.js';
import { expiredTrash, keptPhotoIds, mergeMemos, purgeMemos, wipeMemo } from '../core/memos.js';
import { SyncError } from './github.js';
import { remoteFor } from './remote.js';

const RETRIES = 3;
const UNDO_MS = 10000; // 되돌리기(5초)가 끝난 뒤에 저장소 파일을 지운다

export async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function createExtras({ store, blobs, fetchFn = (...a) => fetch(...a), now = () => Date.now(), onChange = () => {}, onError = () => {} }) {
  const uploading = new Set();
  const errors = new Map(); // id → 올리지 못한 이유. 같은 이유는 한 번만 알린다
  function report(att, error) {
    const reason = error.kind === 'offline' ? '연결이 안 돼요. 연결되면 다시 올립니다'
      : error instanceof SyncError ? error.message : '파일을 읽지 못했어요';
    if (errors.get(att.id) === reason) return;
    errors.set(att.id, reason);
    onError(`“${att.name}” 올리기 실패: ${reason}`);
  }
  const records = (cfg) => [...store.load(cfg.path).doc.items, ...store.box('memos', cfg.path).doc.memos];
  function setState(cfg, id, value) {
    const b = store.box('files', cfg.path);
    if (value) b.state[id] = value; else delete b.state[id];
    store.saveBox('files', b, cfg.path);
  }

  async function uploads(cfg) {
    for (const record of records(cfg)) {
      if (record.deleted && !record.trashedAt) continue; // 휴지통 것은 되살릴 수 있게 올린다
      for (const att of liveAttachments(record)) {
        if (!store.box('files', cfg.path).state[att.id] || !isFilePath(att.path, cfg.path)) continue;
        const blob = await blobs.get(att.id);
        if (!blob) { setState(cfg, att.id, null); continue; }
        uploading.add(att.id);
        onChange();
        try {
          await remoteFor(cfg).upload(fetchFn, { ...cfg, path: att.path, base64: await toBase64(blob), message: 'todo: 첨부 추가' });
          setState(cfg, att.id, null);
          errors.delete(att.id);
        } catch (error) {
          report(att, error);
          if (error.kind === 'auth' || error.kind === 'offline') { setState(cfg, att.id, 'wait'); return; }
          setState(cfg, att.id, 'fail');
        } finally {
          uploading.delete(att.id);
          onChange();
        }
      }
    }
  }

  async function memos(cfg) {
    const path = companion(cfg.path, 'memos');
    const stamps = (list) => Object.fromEntries(list.map((m) => [m.id, Number(m.updatedAt) || 0]));
    const pullMerge = async (useEtag) => {
      const etag = useEtag ? store.box('memos', cfg.path).etag : null;
      const res = await remoteFor(cfg).pull(fetchFn, { ...cfg, path, etag, list: 'memos' });
      if (res.type === 'unchanged') return;
      const b = store.box('memos', cfg.path); // 요청 중에 생긴 수정을 놓치지 않도록 응답 뒤에 읽는다
      let ahead;
      if (res.type === 'missing') {
        Object.assign(b, { sha: null, etag: null, base: {} });
        ahead = b.doc.memos.map((m) => m.id);
      } else {
        const merged = mergeMemos(b.doc, res.doc, { pending: b.pending, base: b.base, now: now() });
        Object.assign(b, { doc: merged.doc, sha: res.sha, etag: res.etag, base: stamps(res.doc.memos) });
        ahead = merged.ahead;
        b.pending = Object.fromEntries(Object.entries(b.pending).filter(([id]) => ahead.includes(id)));
      }
      for (const id of ahead) b.pending[id] ??= ++b.rev;
      store.saveBox('memos', b, cfg.path);
    };
    await pullMerge(true);
    // 30일 지난 휴지통은 원격을 받은 뒤에 완전 삭제한다(다른 기기의 복구를 덮지 않게).
    const old = store.box('memos', cfg.path);
    const expired = new Map(expiredTrash(old.doc.memos, now()).map((m) => [m.id, wipeMemo(m, { now: now() })]));
    if (expired.size) {
      old.doc.memos = old.doc.memos.map((m) => expired.get(m.id) ?? m);
      for (const id of expired.keys()) old.pending[id] = ++old.rev;
      store.saveBox('memos', old, cfg.path);
    }
    for (let attempt = 0; ; attempt++) {
      const b = store.box('memos', cfg.path);
      const count = Object.keys(b.pending).length;
      if (!count) break;
      const doc = { ...b.doc, updatedAt: now(), memos: purgeMemos(b.doc.memos, now()) };
      const res = await remoteFor(cfg).push(fetchFn, { ...cfg, path, sha: b.sha, doc, message: `todo: 메모 ${count}건 수정${cfg.device ? ` (${cfg.device})` : ''}` });
      if (res.type === 'ok') {
        const latest = store.box('memos', cfg.path);
        // 드라이브는 덮어쓰기를 막지 못해, 다음 동기화에서 올라간 것을 확인할 때까지 대기 목록에 둔다.
        if (cfg.provider !== 'google') for (const [id, rev] of Object.entries(latest.pending)) if (rev <= b.rev) delete latest.pending[id];
        Object.assign(latest, { sha: res.sha, etag: null, base: stamps(doc.memos) });
        store.saveBox('memos', latest, cfg.path);
        break;
      }
      if (attempt >= RETRIES) throw new SyncError('error', '저장 못 함: 충돌이 계속됩니다');
      await pullMerge(false);
    }
  }

  async function settings(cfg) {
    const path = companion(cfg.path, 'settings');
    for (let attempt = 0; ; attempt++) {
      const cached = store.box('settings', cfg.path);
      const res = await remoteFor(cfg).pull(fetchFn, { ...cfg, path, etag: attempt ? null : cached.etag, list: null });
      const b = store.box('settings', cfg.path);
      if (res.type === 'ok') {
        const mineWins = b.pending && (b.doc.updatedAt || 0) > (res.doc.updatedAt || 0);
        b.doc = mineWins ? { ...res.doc, ...b.doc } : { ...b.doc, ...res.doc };
        Object.assign(b, { pending: mineWins, sha: res.sha, etag: res.etag });
      } else if (res.type === 'missing') {
        Object.assign(b, { sha: null, etag: null });
      }
      store.saveBox('settings', b, cfg.path);
      if (!b.pending) return;
      const pushed = await remoteFor(cfg).push(fetchFn, { ...cfg, path, sha: b.sha, doc: b.doc, message: 'todo: 설정 수정' });
      if (pushed.type === 'ok') {
        const latest = store.box('settings', cfg.path);
        const unconfirmed = cfg.provider === 'google' || latest.doc.updatedAt !== b.doc.updatedAt;
        store.saveBox('settings', { ...latest, pending: unconfirmed, sha: pushed.sha, etag: null }, cfg.path);
        return;
      }
      if (attempt >= RETRIES) throw new SyncError('error', '저장 못 함: 충돌이 계속됩니다');
    }
  }

  // 구글 일정은 Apps Script가 만든 파일을 읽기만 한다. 읽지 못해도 할 일 동기화는 계속한다.
  async function gcal(cfg) {
    try {
      const b = store.box('gcal', cfg.path);
      const res = await remoteFor(cfg).pull(fetchFn, { ...cfg, path: companion(cfg.path, 'gcal'), etag: b.doc ? b.etag : null, list: 'events' });
      if (res.type === 'ok') store.saveBox('gcal', { doc: res.doc, etag: res.etag, state: 'ok' }, cfg.path);
      else if (res.type === 'missing') store.saveBox('gcal', { doc: null, etag: null, state: 'none' }, cfg.path);
      else store.saveBox('gcal', { ...b, state: 'ok' }, cfg.path);
    } catch (error) {
      store.saveBox('gcal', { ...store.box('gcal', cfg.path), state: 'error' }, cfg.path);
      if (error.kind !== 'error') throw error;
    }
  }

  // 오늘의 영어·중국어는 피클이 올린 english.json·chinese.json을 읽기만 한다. 읽지 못해도 동기화는 계속한다.
  async function readOnly(cfg, name) {
    try {
      const b = store.box(name, cfg.path);
      const res = await remoteFor(cfg).pull(fetchFn, { ...cfg, path: companion(cfg.path, name), etag: b.doc ? b.etag : null, list: 'days' });
      if (res.type === 'ok') store.saveBox(name, { doc: res.doc, etag: res.etag, state: 'ok' }, cfg.path);
      else if (res.type === 'missing') store.saveBox(name, { doc: null, etag: null, state: 'none' }, cfg.path);
      else store.saveBox(name, { ...b, state: 'ok' }, cfg.path);
    } catch (error) {
      store.saveBox(name, { ...store.box(name, cfg.path), state: 'error' }, cfg.path);
      if (error.kind !== 'error') throw error;
    }
  }

  // 지운 첨부와 지운 항목의 첨부 파일을 저장소에서도 지운다.
  async function removals(cfg) {
    // 충돌 사본·휴지통처럼 다른 메모의 본문이 아직 가리키는 사진은 지우지 않는다.
    const shown = keptPhotoIds(store.box('memos', cfg.path).doc.memos);
    for (const record of records(cfg)) {
      for (const att of Array.isArray(record.attachments) ? record.attachments : []) {
        // 휴지통에 있는 동안(deleted + trashedAt)은 첨부를 남긴다.
        if ((!att.deleted && (!record.deleted || record.trashedAt)) || shown.has(att.id)) continue;
        const since = att.deleted ? att.at : record.updatedAt;
        const b = store.box('files', cfg.path);
        if (b.removed[att.path] || !isFilePath(att.path, cfg.path) || now() - (since || 0) < UNDO_MS) continue;
        if (!b.state[att.id]) await remoteFor(cfg).removeFile(fetchFn, { ...cfg, path: att.path, message: 'todo: 첨부 삭제' }); // 대기 중이면 올린 적이 없다
        const latest = store.box('files', cfg.path);
        delete latest.state[att.id];
        latest.removed[att.path] = true;
        store.saveBox('files', latest, cfg.path);
        await blobs.delete(att.id);
      }
    }
  }

  return {
    before: uploads,
    async after(cfg) {
      await memos(cfg);
      await settings(cfg);
      if (cfg.provider !== 'google') await gcal(cfg); // 구글 일정 파일은 GitHub 저장소에만 있다
      if (cfg.provider !== 'google') { await readOnly(cfg, 'english'); await readOnly(cfg, 'chinese'); }
      await removals(cfg);
    },
    isUploading: (id) => uploading.has(id),
    errorOf: (id) => errors.get(id),
    clearError: (id) => errors.delete(id),
  };
}
