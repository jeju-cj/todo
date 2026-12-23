// 구글 로그인 화면으로 다녀오는 흐름. 돌아온 값은 앱을 그리기 전에 주소에서 꺼내 지운다.
import { connectGoogle, shouldRenew } from '../sync/connect.js';
import { accountEmail } from '../sync/drive.js';
import { authUrl, GOOGLE_CLIENT_ID, GOOGLE_ENABLED, readReturn } from '../sync/google-auth.js';

const STATE = 'jejucj.todo.google-state';
const TRIED = 'jejucj.todo.google-tried';
export const googleOn = () => GOOGLE_ENABLED && !!GOOGLE_CLIENT_ID;

export function signIn(store, { silent = false } = {}) {
  const state = crypto.randomUUID();
  localStorage.setItem(STATE, state);
  const url = authUrl({ clientId: GOOGLE_CLIENT_ID, redirectUri: new URL('./', location.href).href, state, silent, hint: store.google() ? store.googleEmail() : '' });
  if (silent) location.replace(url); else location.assign(url);
}

export function takeReturn() {
  const back = readReturn(location.hash, localStorage.getItem(STATE), Date.now());
  if (back) localStorage.removeItem(STATE);
  // 받아들이지 않는 로그인 결과라도 토큰이 주소에 남지 않게 지운다.
  if (back || /[#&](access_token|error)=/.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
  return back;
}

// 만료가 확인되면(401) 화면 없이 한 번 다시 받아 본다. 401을 받았다는 것은 인터넷이 된다는 뜻이라,
// 연결 안 된 와이파이에서 앱이 오류 화면으로 넘어가지 않는다. 이동했으면 true.
export function renewIfExpired(store, { status, busy }) {
  if (status !== 'auth' || busy || !googleOn() || location.hash || store.config().provider !== 'google') return false;
  const now = Date.now();
  if (!shouldRenew(store.google(), { now, lastTried: Number(localStorage.getItem(TRIED)) || 0, online: navigator.onLine })) return false;
  localStorage.setItem(TRIED, String(now));
  signIn(store, { silent: true });
  return true;
}

export async function finishSignIn({ store, blobs, sync, app }, back) {
  if (back.error) {
    if (back.error === 'access_denied') app.notify('구글 로그인을 하지 않았어요');
    return;
  }
  try {
    const email = await accountEmail((...a) => fetch(...a), back.token);
    const linked = await connectGoogle({ store, blobs }, { ...back, email }, {
      confirmSwitch: async (from, to) => confirm(`이 기기의 내용을 ${to} 계정에 합칠까요?\n(이전 계정: ${from})`),
    });
    if (!linked) return;
    app.refresh();
    await sync.sync();
  } catch (error) {
    app.notify(error.message);
  }
}
