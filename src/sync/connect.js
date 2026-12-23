// 구글 계정 연결·끊기. 기기의 내용은 어느 경우에도 지우지 않는다.
import { liveAttachments } from '../core/attach.js';

// 새로 연결하거나 계정이 바뀌면 원격 표시를 버리고 기기에 있는 것을 모두 올릴 대상으로 만든다.
export async function connectGoogle({ store, blobs }, { token, expiresAt, email }, { confirmSwitch }) {
  if (store.config().provider === 'github') return false;
  const linked = store.google();
  const last = store.googleEmail();
  if (last && last !== email && !(await confirmSwitch(last, email))) return false;
  store.setGoogle({ token, expiresAt, email });
  store.setGoogleEmail(email);
  if (linked && last === email) return true;
  store.forgetRemote();
  store.saveBox('gcal', { doc: null, etag: null, state: '' });
  store.saveBox('memos', { ...store.box('memos'), base: {} });
  store.saveBox('settings', { ...store.box('settings'), pending: true });
  store.saveBox('files', { ...store.box('files'), removed: {} });
  for (const record of [...store.items(), ...store.memos()]) {
    for (const att of liveAttachments(record)) {
      if (await blobs.get(att.id)) store.setFileState(att.id, 'wait');
    }
  }
  return true;
}

export const disconnectGoogle = (store) => store.setGoogle(null);

const RETRY_MS = 3600000;
export const shouldRenew = (google, { now, lastTried, online }) => !!google && online && now >= google.expiresAt && now - lastTried >= RETRY_MS;
