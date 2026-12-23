// 가짜 fetch만 쓴다. 구글에 실제 요청은 없다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { authUrl, GOOGLE_CLIENT_ID, readReturn } from '../src/sync/google-auth.js';

const NOW = Date.parse('2026-12-23T10:00:00+09:00');
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

test('로그인 주소: 토큰 방식, 앱 전용 공간 권한 하나, state', () => {
  const u = new URL(authUrl({ clientId: GOOGLE_CLIENT_ID, redirectUri: 'https://jeju-cj.github.io/todo/', state: 'abc' }));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const q = Object.fromEntries(u.searchParams);
  assert.equal(q.response_type, 'token');
  assert.equal(q.scope, SCOPE);
  assert.equal(q.state, 'abc');
  assert.equal(q.redirect_uri, 'https://jeju-cj.github.io/todo/');
  assert.match(q.client_id, /\.apps\.googleusercontent\.com$/);
  assert.equal(q.prompt, undefined);
  const s = new URL(authUrl({ clientId: 'x', redirectUri: 'r', state: 's', silent: true, hint: 'a@example.com' })).searchParams;
  assert.equal(s.get('prompt'), 'none');
  assert.equal(s.get('login_hint'), 'a@example.com');
});

test('돌아온 주소: state가 맞을 때만 받아들인다', () => {
  const hash = `#access_token=tok&token_type=Bearer&expires_in=3599&state=abc`;
  assert.deepEqual(readReturn(hash, 'abc', NOW), { token: 'tok', expiresAt: NOW + 3599000 });
  assert.deepEqual(readReturn('#error=interaction_required&state=abc', 'abc', NOW), { error: 'interaction_required' });
  for (const [h, saved] of [[hash, 'zzz'], [hash, ''], [hash, null], ['', 'abc'], ['#add', 'abc'], ['#access_token=tok', 'abc']]) {
    assert.equal(readReturn(h, saved, NOW), null, `${h} / ${saved}`);
  }
});

const { accountEmail, download, pull, push, removeFile, upload } = await import('../src/sync/drive.js');
const { encodeBase64 } = await import('../src/sync/github.js');
const { fakeDrive } = await import('./fake-drive.js');
const T = 'fake-google-token';
const doc = (items) => ({ schema: 1, updatedAt: 1, items });
const get = (g, extra) => pull(g.fetch, { token: T, path: 'todos.json', ...extra });
const put = (g, d, sha) => push(g.fetch, { token: T, path: 'todos.json', doc: d, sha });

test('드라이브: 없으면 missing, 만들고 다시 읽기, 그대로면 내려받지 않는다', async () => {
  const g = fakeDrive();
  assert.deepEqual(await get(g), { type: 'missing' });
  const made = await put(g, doc([{ id: 'a', title: '거래처 A 😀' }]), null);
  assert.equal(made.type, 'ok');
  const res = await get(g);
  assert.equal(res.doc.items[0].title, '거래처 A 😀');
  assert.equal(res.sha, made.sha);
  g.calls.length = 0;
  assert.deepEqual(await get(g, { etag: res.etag }), { type: 'unchanged' });
  assert.ok(!g.calls.some((c) => c.url.includes('alt=media')));
  assert.ok(g.calls.every((c) => c.url.startsWith('https://www.googleapis.com/')));
});

test('드라이브: 내가 읽은 뒤 바뀌었으면 덮지 않는다', async () => {
  const g = fakeDrive();
  const first = await put(g, doc([]), null);
  const second = await put(g, doc([{ id: 'b' }]), first.sha);
  assert.equal(second.type, 'ok');
  assert.deepEqual(await put(g, doc([]), first.sha), { type: 'conflict' });
  assert.deepEqual(await put(g, doc([]), null), { type: 'conflict' }, '그 사이 다른 기기가 만들었다');
  assert.equal((await get(g)).doc.items.length, 1);
});

test('드라이브: 같은 이름이 둘이면 먼저 만든 것을 쓴다', async () => {
  const g = fakeDrive();
  g.add('todos.json', JSON.stringify(doc([{ id: 'old' }])));
  g.add('todos.json', JSON.stringify(doc([{ id: 'new' }])));
  assert.equal((await get(g)).doc.items[0].id, 'old');
});

test('드라이브: 첨부 올리기·받기·지우기, 계정 확인', async () => {
  const g = fakeDrive();
  await upload(g.fetch, { token: T, path: 'files/x.png', base64: encodeBase64('그림') });
  await upload(g.fetch, { token: T, path: 'files/x.png', base64: encodeBase64('그림') });
  assert.equal(g.named('files/x.png').length, 1, '이미 있으면 다시 만들지 않는다');
  assert.equal(await (await download(g.fetch, { token: T, path: 'files/x.png' })).text(), '그림');
  await removeFile(g.fetch, { token: T, path: 'files/x.png' });
  await removeFile(g.fetch, { token: T, path: 'files/x.png' });
  assert.equal(g.named('files/x.png').length, 0);
  assert.equal(await accountEmail(g.fetch, T), 'user@example.com');
});

test('드라이브 오류: 종류별 문구, 토큰은 담지 않고, 못 읽는 파일은 덮지 않는다', async () => {
  const cases = [[401, {}, 'auth', /구글에 다시 연결/], [403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, 'error', /용량이 가득/], [500, {}, 'error', /구글 드라이브 오류 \(500\)/]];
  for (const [status, body, kind, message] of cases) {
    const g = fakeDrive();
    g.fail = { status, body };
    await assert.rejects(get(g), (e) => e.kind === kind && message.test(e.message) && !e.message.includes(T));
  }
  const off = fakeDrive();
  off.offline = true;
  await assert.rejects(get(off), (e) => e.kind === 'offline');
  for (const text of ['{oops', JSON.stringify({ schema: 9, items: [] }), JSON.stringify({ schema: 1 })]) {
    const g = fakeDrive();
    g.add('todos.json', text);
    await assert.rejects(get(g), /덮어쓰지 않았습니다/);
  }
});
