// 실제 계정 확인용. 확인이 끝나면 지운다.
import { authUrl, GOOGLE_CLIENT_ID, readReturn } from './src/sync/google-auth.js';

const KEY = 'jejucj.todo.google-test-state';
const redirectUri = location.origin + location.pathname;
const log = (text) => { document.getElementById('log').textContent += `${text}\n`; };

document.getElementById('go').addEventListener('click', () => {
  const state = crypto.randomUUID();
  localStorage.setItem(KEY, state);
  location.assign(authUrl({ clientId: GOOGLE_CLIENT_ID, redirectUri, state }));
});

async function check(token) {
  const call = async (name, url, init = {}) => {
    const res = await fetch(url, { ...init, cache: 'no-store', headers: { Authorization: `Bearer ${token}`, ...init.headers } });
    log(`${res.ok ? '성공' : '실패'} (${res.status}) ${name}`);
    if (!res.ok) throw new Error((await res.text()).slice(0, 300));
    return res;
  };
  const files = 'https://www.googleapis.com/drive/v3/files';
  const made = await (await call('만들기', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,headRevisionId', {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/related; boundary=b' },
    body: `--b\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name: 'test.json', parents: ['appDataFolder'] })}\r\n--b\r\nContent-Type: application/json\r\n\r\n{"말":"안녕"}\r\n--b--`,
  })).json();
  log(`버전 표시 ${made.headRevisionId ? '있음' : '없음'}`);
  log(`읽은 내용 ${await (await call('읽기', `${files}/${made.id}?alt=media`)).text()}`);
  await call('지우기', `${files}/${made.id}`, { method: 'DELETE' });
  await call('계정 확인', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
  log('모두 끝났습니다. 이 화면을 캡처해 보내 주세요.');
}

const back = readReturn(location.hash, localStorage.getItem(KEY), Date.now());
if (back) {
  history.replaceState(null, '', redirectUri);
  localStorage.removeItem(KEY);
  if (back.error) log(`로그인 실패: ${back.error}`);
  else check(back.token).catch((e) => log(`오류: ${e.message}`));
}
