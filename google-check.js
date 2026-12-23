// 실제 계정 확인용. 앱이 쓰는 함수를 그대로 불러 시험한다. 확인이 끝나면 지운다.
import { authUrl, GOOGLE_CLIENT_ID, readReturn } from './src/sync/google-auth.js';
import { accountEmail, download, pull, push, removeFile, upload } from './src/sync/drive.js';

const KEY = 'jejucj.todo.google-test-state';
const redirectUri = location.origin + location.pathname;
const log = (text) => { document.getElementById('log').textContent += `${text}\n`; };
const net = (...a) => fetch(...a);
let failed = 0;
const check = (name, ok, more = '') => { if (!ok) failed += 1; log(`${ok ? '성공' : '실패'} ${name}${more ? ` (${more})` : ''}`); };

function go(extra) {
  const state = crypto.randomUUID();
  localStorage.setItem(KEY, state);
  location.assign(authUrl({ clientId: GOOGLE_CLIENT_ID, redirectUri, state, ...extra }));
}
document.getElementById('go').addEventListener('click', () => go());

async function run(token, silent) {
  const email = await accountEmail(net, token);
  check('계정 확인', !!email, email);
  if (silent) {
    log(failed ? `실패 ${failed}건` : '자동 갱신까지 모두 성공했습니다. 이 화면을 캡처해 보내 주세요.');
    return;
  }
  const at = { token, path: 'check-test.json' };
  await removeFile(net, at);
  check('없는 파일', (await pull(net, at)).type === 'missing');
  const doc = { schema: 1, items: [{ id: '한글' }] };
  const made = await push(net, { ...at, doc, sha: null });
  check('만들기', made.type === 'ok' && !!made.sha);
  const read = await pull(net, at);
  check('찾아 읽기', read.type === 'ok' && read.doc.items[0].id === '한글' && read.sha === made.sha);
  const next = await push(net, { ...at, doc: { ...doc, items: [] }, sha: made.sha });
  check('고치기', next.type === 'ok' && next.sha !== made.sha);
  check('고친 내용', (await pull(net, at)).doc.items.length === 0);
  check('옛 버전으로는 저장 안 함', (await push(net, { ...at, doc, sha: made.sha })).type === 'conflict');
  await removeFile(net, at);
  check('지우기', (await pull(net, at)).type === 'missing');

  log('큰 첨부(10MB) 올리는 중…');
  const bytes = new Uint8Array(10 * 1024 * 1024).map((_, i) => i % 251);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const big = { token, path: 'files/check/big.pdf' };
  await removeFile(net, big);
  await upload(net, { ...big, base64: btoa(bin) });
  const got = new Uint8Array(await (await download(net, big)).arrayBuffer());
  check('10MB 올리고 받기', got.length === bytes.length && got[12345] === bytes[12345]);
  await removeFile(net, big);
  if (failed) { log(`실패 ${failed}건. 이 화면을 캡처해 보내 주세요.`); return; }
  log('이어서 자동 갱신을 시험합니다. 잠깐 다른 화면이 보였다가 돌아옵니다.');
  sessionStorage.setItem(KEY, document.getElementById('log').textContent);
  setTimeout(() => go({ silent: true, hint: email }), 1500);
}

const back = readReturn(location.hash, localStorage.getItem(KEY), Date.now());
if (location.hash) history.replaceState(null, '', redirectUri);
if (back) {
  localStorage.removeItem(KEY);
  const before = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  if (before) log(before.trimEnd());
  if (back.error) log(`${before ? '자동 갱신' : '로그인'} 실패: ${back.error}`);
  else run(back.token, !!before).catch((e) => log(`오류: ${e.message}`));
}
