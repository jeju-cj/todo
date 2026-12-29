// 구글 계정 연결·끊기. 기기의 내용은 어느 경우에도 지우지 않는다.
import { liveAttachments } from '../core/attach.js';

// 다른 저장 위치로 옮길 때: 원격 표시를 버리고 기기에 있는 것을 모두 올릴 대상으로 만든다.
export async function markAllForUpload({ store, blobs }, { keepBase = false } = {}) {
  store.forgetRemote();
  store.saveBox('gcal', { doc: null, etag: null, state: '' });
  store.saveBox('english', { doc: null, etag: null, state: '' });
  store.saveBox('chinese', { doc: null, etag: null, state: '' });
  if (!keepBase) store.saveBox('memos', { ...store.box('memos'), base: {} });
  store.saveBox('settings', { ...store.box('settings'), pending: true });
  store.saveBox('files', { ...store.box('files'), removed: {} });
  for (const record of [...store.items(), ...store.memos()]) {
    for (const att of liveAttachments(record)) {
      if (await blobs.get(att.id)) store.setFileState(att.id, 'wait');
    }
  }
}

// 새로 연결하거나 계정이 바뀌면 기기에 있는 것을 모두 올릴 대상으로 만든다.
export async function connectGoogle({ store, blobs }, { token, expiresAt, email }, { confirmSwitch }) {
  if (store.config().provider === 'github') return false;
  const linked = store.google();
  const last = store.googleEmail();
  if (last && last !== email && !(await confirmSwitch(last, email))) return false;
  store.setGoogle({ token, expiresAt, email });
  store.setGoogleEmail(email);
  if (linked && last === email) return true;
  // 같은 계정으로 다시 연결하면 memos base를 남겨, 끊은 동안 고친 것이 충돌로 보이지 않게 한다.
  await markAllForUpload({ store, blobs }, { keepBase: last === email });
  return true;
}

export const disconnectGoogle = (store) => store.setGoogle(null);

const RETRY_MS = 3600000;
export const shouldRenew = (google, { now, lastTried, online }) => !!google && online && now >= google.expiresAt && now - lastTried >= RETRY_MS;
