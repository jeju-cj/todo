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
  assert.equal(q.prompt, 'select_account', '처음 로그인은 계정을 고르게 한다');
  assert.equal(new URL(authUrl({ clientId: 'x', redirectUri: 'r', state: 's', hint: 'a@example.com' })).searchParams.get('prompt'), null);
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

const { createStore } = await import('../src/storage/store.js');
const { createSync } = await import('../src/sync/engine.js');
const { createExtras } = await import('../src/sync/extras.js');
const { remoteFor } = await import('../src/sync/remote.js');
const github = await import('../src/sync/github.js');
const drive = await import('../src/sync/drive.js');
const { createItem } = await import('../src/core/items.js');

export function device(g, { google = true, token = '' } = {}) {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  const store = createStore(storage);
  if (google) store.setGoogle({ token: T, expiresAt: NOW + 3600000, email: 'user@example.com' });
  if (token) store.setSetting('token', token);
  const files = new Map();
  const blobs = { get: async (id) => files.get(id), put: async (id, v) => files.set(id, v), delete: async (id) => files.delete(id) };
  const extras = createExtras({ store, blobs, fetchFn: g.fetch });
  const sync = createSync({ store, fetchFn: g.fetch, extras, delay: 5 });
  return {
    store, blobs, files, sync,
    add: (title) => store.put(createItem({ area: 'work', title, client: '거래처 A' })),
    memo: (id, title, updatedAt = NOW, extra = {}) => store.putMemo({ id, title, body: '본문', client: '거래처 A', date: '2026-12-23', attachments: [], createdAt: NOW, updatedAt, deleted: false, ...extra }),
    titles: () => store.items().map((t) => t.title).sort(),
    memoTitles: () => store.memos().map((m) => m.title).sort(),
  };
}
const synced = async (d) => { await d.sync.sync(); assert.equal(d.sync.status().kind, 'ok', d.sync.status().message); };

test('연결 종류: GitHub 토큰이 있으면 GitHub, 아니면 구글', () => {
  const g = fakeDrive();
  assert.equal(device(g).store.config().provider, 'google');
  assert.equal(remoteFor(device(g).store.config()).push, drive.push);
  const both = device(g, { token: 'fake_token_for_tests' }).store.config();
  assert.deepEqual([both.provider, both.token], ['github', 'fake_token_for_tests']);
  assert.equal(remoteFor(both).push, github.push);
  assert.equal(device(g, { google: false }).store.config().provider, '');
});

test('두 기기가 드라이브로 할 일·메모·설정·첨부를 주고받는다', async () => {
  const g = fakeDrive();
  const phone = device(g);
  const pc = device(g);
  phone.add('폰에서');
  const att = { id: 'att1', name: 'a.png', path: 'files/m1/att1.png', size: 3, at: NOW };
  phone.memo('m1', '상담', NOW, { attachments: [att] });
  phone.files.set('att1', new Blob(['abc']));
  phone.store.setFileState('att1', 'wait');
  phone.store.setShared({ quote: false }, NOW);
  await synced(phone);
  await synced(pc);
  assert.deepEqual(pc.titles(), ['폰에서']);
  assert.deepEqual(pc.memoTitles(), ['상담']);
  assert.equal(pc.store.quoteOn(), false);
  assert.equal(g.named('files/m1/att1.png').length, 1);
  assert.equal(g.named('gcal.json').length + g.calls.filter((c) => c.url.includes('gcal')).length, 0, '구글 일정 파일은 찾지 않는다');
});

test('거의 동시에 저장해 덮여도 다음 동기화에서 되살아난다', async () => {
  const g = fakeDrive();
  const phone = device(g);
  const pc = device(g);
  phone.add('처음');
  phone.memo('m1', '첫 메모');
  await synced(phone);
  await synced(pc);
  const before = ['todos.json', 'memos.json'].map((n) => [g.named(n)[0], g.named(n)[0].content]);
  pc.add('PC에서');
  pc.memo('m2', 'PC 메모');
  await synced(pc);
  for (const [file, content] of before) Object.assign(file, { content, rev: (g.n += 1) }); // 덮임
  await synced(pc);
  await synced(phone);
  assert.deepEqual(phone.titles(), ['PC에서', '처음']);
  assert.deepEqual(phone.memoTitles(), ['PC 메모', '첫 메모']);
});

test('같은 이름의 파일이 둘 생겨도 양쪽 내용이 남는다', async () => {
  const g = fakeDrive();
  const phone = device(g);
  const pc = device(g);
  phone.add('폰에서');
  await synced(phone);
  g.add('todos.json', JSON.stringify(doc([])));
  pc.add('PC에서');
  await synced(pc);
  await synced(phone);
  assert.deepEqual(phone.titles(), ['PC에서', '폰에서']);
});

test('GitHub 토큰 기기는 구글에 요청하지 않는다', async () => {
  const g = fakeDrive();
  const d = device(g, { token: 'fake_token_for_tests' });
  d.add('하나');
  await d.sync.sync();
  assert.ok(g.calls.every((c) => c.url.startsWith('https://api.github.com/')));
});

const { connectGoogle, disconnectGoogle, shouldRenew } = await import('../src/sync/connect.js');
const login = (email = 'user@example.com', token = T) => ({ token, expiresAt: NOW + 3600000, email });
const yes = { confirmSwitch: async () => true };

test('GitHub에서 쓰던 기기를 구글로: 메모·설정·기기의 사진까지 올라간다', async () => {
  const g = fakeDrive();
  const d = device(g, { google: false, token: 'fake_token_for_tests' });
  d.add('하나');
  d.memo('m1', '상담', NOW, { attachments: [{ id: 'att1', name: 'a.png', path: 'files/m1/att1.png', size: 3, at: NOW }] });
  d.files.set('att1', new Blob(['abc']));
  d.store.setShared({ quote: false }, NOW);
  // GitHub에 다 올린 상태를 흉내 낸다
  d.store.saveBox('memos', { ...d.store.box('memos'), pending: {}, base: { m1: NOW }, sha: 'gh', etag: 'gh' });
  d.store.saveBox('settings', { ...d.store.box('settings'), pending: false, sha: 'gh', etag: 'gh' });
  d.store.save({ ...d.store.load(), pending: {}, sha: 'gh', etag: 'gh' });
  assert.equal(await connectGoogle(d, login(), yes), false, '토큰이 있으면 연결하지 않는다');
  d.store.saveBox('gcal', { doc: { schema: 1, events: [] }, etag: 'gh', state: 'ok' });
  d.store.setSetting('token', '');
  assert.equal(await connectGoogle(d, login(), yes), true);
  assert.equal(d.store.box('gcal').doc, null, '이전 연결의 구글 일정은 비운다');
  await synced(d);
  assert.equal(g.read('todos.json').items.length, 1);
  assert.equal(g.read('memos.json').memos.length, 1);
  assert.equal(g.read('settings.json').quote, false);
  assert.equal(g.named('files/m1/att1.png').length, 1);
});

test('같은 계정 다시 연결은 대기 목록을 두고, 다른 계정은 먼저 묻는다', async () => {
  const g = fakeDrive();
  const d = device(g, { google: false });
  d.add('하나');
  await connectGoogle(d, login(), yes);
  await synced(d);
  d.add('만료 중 입력');
  const before = d.store.load().pending;
  assert.equal(await connectGoogle(d, login('user@example.com', 'next'), yes), true);
  assert.deepEqual(d.store.load().pending, before);
  assert.equal(d.store.config().token, 'next');
  disconnectGoogle(d.store);
  assert.equal(d.store.config().provider, '');
  assert.deepEqual(d.titles(), ['만료 중 입력', '하나']);
  const asked = [];
  const no = { confirmSwitch: async (from, to) => { asked.push([from, to]); return false; } };
  assert.equal(await connectGoogle(d, login('other@example.com'), no), false);
  assert.deepEqual(asked, [['user@example.com', 'other@example.com']]);
  assert.equal(d.store.config().provider, '');
  assert.equal(await connectGoogle(d, login('other@example.com'), yes), true);
});

test('만료된 채 입력하면 기기에 남고 다시 연결하면 올라간다', async () => {
  const g = fakeDrive();
  const d = device(g);
  d.add('하나');
  g.fail = { status: 401, body: {} };
  await d.sync.sync();
  assert.equal(d.sync.status().kind, 'auth');
  assert.deepEqual(d.titles(), ['하나']);
  g.fail = null;
  await connectGoogle(d, login(), yes);
  await synced(d);
  assert.equal(g.read('todos.json').items.length, 1);
});

test('조용한 갱신은 만료됐고 온라인이며 1시간 안에 시도하지 않았을 때만', () => {
  const g = { expiresAt: NOW };
  const base = { now: NOW, lastTried: 0, online: true };
  assert.equal(shouldRenew(g, base), true);
  assert.equal(shouldRenew({ expiresAt: NOW + 1 }, base), false);
  assert.equal(shouldRenew(null, base), false);
  assert.equal(shouldRenew(g, { ...base, online: false }), false);
  assert.equal(shouldRenew(g, { ...base, lastTried: NOW - 3599999 }), false);
  assert.equal(shouldRenew(g, { ...base, lastTried: NOW - 3600000 }), true);
});

test('만료 토큰으로 돌던 동기화가 실패해도, 그 사이 다시 연결했으면 이어서 올린다', async () => {
  const g = fakeDrive();
  const d = device(g);
  d.add('하나');
  let running;
  g.hooks.push(async () => {
    d.store.setGoogle({ ...d.store.google(), token: 'fresh' });
    running = d.sync.sync();
    g.fail = { status: 401, body: {} };
  });
  g.hooks.push(() => {}); // 첫 요청의 응답은 401
  const realFetch = g.fetch;
  let n = 0;
  const fetchFn = async (...a) => { const res = await realFetch(...a); if ((n += 1) === 1) g.fail = null; return res; };
  const sync = createSync({ store: d.store, fetchFn, delay: 5 });
  d.sync = sync;
  await sync.sync();
  await running;
  assert.equal(sync.status().kind, 'ok', sync.status().message);
  assert.equal(g.named('todos.json').length, 1);
});

const { markAllForUpload } = await import('../src/sync/connect.js');

test('같은 메모를 거의 동시에 고쳐 덮여도 충돌 사본이 남는다', async () => {
  const g = fakeDrive();
  const phone = device(g);
  const pc = device(g);
  phone.memo('m1', '상담', NOW, { body: '처음' });
  await synced(phone);
  await synced(phone);
  await synced(pc);
  phone.memo('m1', '상담', NOW + 1000, { body: '폰에서 고침' });
  pc.memo('m1', '상담', NOW + 2000, { body: 'PC에서 고침' });
  const file = g.named('memos.json')[0];
  const before = [file.content, file.rev];
  await synced(phone);
  const phones = file.content;
  Object.assign(file, { content: before[0], rev: before[1] });
  await synced(pc); // PC는 폰이 저장하기 전 버전을 보고 저장했다
  assert.notDeepEqual(file.content, phones);
  await synced(phone);
  await synced(pc);
  for (const d of [phone, pc]) assert.deepEqual(d.store.memos().map((m) => m.body).sort(), ['PC에서 고침', '폰에서 고침']);
  await synced(phone); // 사본이 올라간 것을 확인
  assert.deepEqual(phone.store.box('memos').pending, {});
});

test('설정이 덮여도 더 새 값이 다시 올라간다', async () => {
  const g = fakeDrive();
  const phone = device(g);
  phone.store.setShared({ startView: '업무' }, NOW);
  await synced(phone);
  await synced(phone);
  const file = g.named('settings.json')[0];
  const before = file.content;
  phone.store.setShared({ startView: '메모' }, NOW + 1000);
  await synced(phone);
  Object.assign(file, { content: before, rev: (g.n += 1) });
  await synced(phone);
  assert.equal(g.read('settings.json').startView, '메모');
  await synced(phone);
  assert.equal(phone.store.box('settings').pending, false);
});

test('같은 계정으로 다시 연결해도 가짜 충돌 사본이 생기지 않는다', async () => {
  const g = fakeDrive();
  const d = device(g, { google: false });
  await connectGoogle(d, login(), yes);
  d.memo('m1', '상담', NOW, { body: '처음' });
  await synced(d);
  await synced(d);
  disconnectGoogle(d.store);
  d.memo('m1', '상담', NOW + 1000, { body: '끊고 고침' });
  await connectGoogle(d, login(), yes);
  await synced(d);
  assert.deepEqual(d.store.memos().map((m) => m.body), ['끊고 고침']);
});

test('구글에서 GitHub 토큰으로 옮길 때 올릴 대상으로 다시 표시한다', async () => {
  const g = fakeDrive();
  const d = device(g);
  d.files.set('att1', new Blob(['abc']));
  d.memo('m1', '상담', NOW, { attachments: [{ id: 'att1', name: 'a.png', path: 'files/m1/att1.png', size: 3, at: NOW }] });
  await synced(d);
  await synced(d);
  await markAllForUpload(d);
  assert.equal(d.store.fileState('att1'), 'wait');
  assert.equal(d.store.box('settings').pending, true);
  assert.deepEqual(d.store.box('memos').base, {});
});

test('구글 로그인 화면이 켜져 있다(실제 계정 확인 뒤)', async () => {
  const { GOOGLE_ENABLED } = await import('../src/sync/google-auth.js');
  assert.equal(GOOGLE_ENABLED, true);
});
