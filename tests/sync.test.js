// 가짜 fetch만 쓴다. 실제 네트워크 요청은 없다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createItem } from '../src/core/items.js';
import { createStore, isValidPath, isValidToken } from '../src/storage/store.js';
import { createSync } from '../src/sync/engine.js';
import { decodeBase64, encodeBase64, REPO_URL } from '../src/sync/github.js';

const TOKEN = 'fake_token_for_tests';

function fakeGitHub() {
  const gh = { files: {}, calls: [], version: 0, hooks: [], access: true };
  const reply = (status, body, headers = {}) => ({ status, json: async () => body, headers: { get: (k) => headers[k.toLowerCase()] ?? null } });
  gh.write = (path, doc) => (gh.files[path] = { sha: `sha${++gh.version}`, content: encodeBase64(JSON.stringify(doc)) });
  gh.read = (path) => JSON.parse(decodeBase64(gh.files[path].content));
  gh.fetch = async (url, init) => {
    const method = init.method ?? 'GET';
    if (url === REPO_URL.replace('/contents/', '')) return reply(gh.access ? 200 : 404, {});
    const path = url.slice(REPO_URL.length);
    gh.calls.push({ method, path, headers: init.headers, body: init.body && JSON.parse(init.body) });
    const hooked = gh.hooks.shift()?.(method, path);
    if (hooked === 'offline') throw new TypeError('network');
    if (typeof hooked === 'number') return reply(hooked, {});
    const file = gh.files[path];
    if (method === 'GET') {
      if (!file) return reply(404, {});
      const etag = `"${file.sha}"`;
      if (init.headers['If-None-Match'] === etag) return reply(304);
      return reply(200, { encoding: 'base64', content: file.content.replace(/(.{60})/g, '$1\n'), sha: file.sha }, { etag });
    }
    const { content, sha } = JSON.parse(init.body);
    if (file && sha !== file.sha) return reply(sha ? 409 : 422, {});
    gh.files[path] = { sha: `sha${++gh.version}`, content };
    return reply(file ? 200 : 201, { content: { sha: gh.files[path].sha } });
  };
  return gh;
}

function device(gh, { token = TOKEN, name = '폰' } = {}) {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  const store = createStore(storage);
  store.setSetting('token', token);
  store.setSetting('device', name);
  const sync = createSync({ store, fetchFn: gh.fetch, delay: 5 });
  const add = (title) => {
    const item = createItem({ area: 'work', title, client: '거래처 A' });
    store.put(item);
    return item;
  };
  return { map, store, sync, add, titles: () => store.items().map((t) => t.title).sort() };
}
const pendingCount = (d) => Object.keys(d.store.load().pending).length;
const methods = (gh) => gh.calls.map((c) => c.method);

test('base64: 한글과 큰 파일', () => {
  const text = '거래처 가나다 😀 '.repeat(20000);
  assert.equal(decodeBase64(encodeBase64(text)), text);
});

test('설정 값 검사', () => {
  assert.ok(isValidPath('todos-test.json'));
  assert.ok(!isValidPath('../x.json') && !isValidPath('a.txt') && !isValidPath('a?ref=1.json'));
  assert.ok(isValidToken(TOKEN) && !isValidToken('abc def ghij\n'));
});

test('토큰이 없으면 요청 없이 기기에만 저장', async () => {
  const gh = fakeGitHub();
  const d = device(gh, { token: '' });
  d.add('하나');
  await d.sync.sync();
  d.sync.schedule();
  assert.equal(gh.calls.length, 0);
  assert.equal(d.sync.status().kind, 'local');
});

test('404 첫 생성: sha 없이 PUT, 헤더와 커밋 메시지', async () => {
  const gh = fakeGitHub();
  const d = device(gh);
  d.add('하나');
  await d.sync.sync();
  assert.deepEqual(methods(gh), ['GET', 'PUT']);
  const put = gh.calls[1];
  assert.ok(!('sha' in put.body));
  assert.equal(put.body.message, 'todo: 앱에서 1건 수정 (폰)');
  assert.equal(put.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(put.headers['X-GitHub-Api-Version'], '2022-11-28');
  assert.equal(gh.read('todos.json').items[0].title, '하나');
  assert.equal(pendingCount(d), 0);
  assert.equal(d.sync.status().kind, 'ok');
});

test('저장소 권한이 없으면 파일 없음이 아니라 접근 오류', async () => {
  const gh = fakeGitHub();
  gh.access = false;
  const d = device(gh);
  await d.sync.sync();
  assert.equal(d.sync.status().kind, 'error');
  assert.match(d.sync.status().message, /저장소에 접근할 수 없습니다/);
});

test('빈 상태에서 404면 파일을 만들지 않음', async () => {
  const gh = fakeGitHub();
  await device(gh).sync.sync();
  assert.deepEqual(methods(gh), ['GET']);
});

test('304: ETag를 보내고 올릴 것이 없으면 PUT 없음', async () => {
  const gh = fakeGitHub();
  gh.write('todos.json', { schema: 1, updatedAt: 1, items: [{ id: 'c-1', title: '채팅에서', area: 'work', updatedAt: 1 }] });
  const d = device(gh);
  await d.sync.sync();
  await d.sync.sync();
  assert.deepEqual(methods(gh), ['GET', 'GET']);
  assert.ok(gh.calls[1].headers['If-None-Match']);
  assert.deepEqual(d.titles(), ['채팅에서']);
  assert.equal(d.sync.status().kind, 'ok');
});

test('두 기기 합치기', async () => {
  const gh = fakeGitHub();
  const phone = device(gh);
  const pc = device(gh, { name: 'PC' });
  phone.add('폰에서');
  await phone.sync.sync();
  pc.add('PC에서');
  await pc.sync.sync();
  await phone.sync.sync();
  assert.deepEqual(phone.titles(), ['PC에서', '폰에서']);
  assert.deepEqual(pc.titles(), phone.titles());
});

test('409: 다시 받아 합치고 재시도', async () => {
  const gh = fakeGitHub();
  gh.write('todos.json', { schema: 1, updatedAt: 1, items: [] });
  const d = device(gh);
  d.add('내 것');
  gh.hooks.push(null, () => { gh.write('todos.json', { schema: 1, updatedAt: 2, items: [{ id: 'c-2', title: '끼어든 것', updatedAt: 2 }] }); });
  await d.sync.sync();
  assert.deepEqual(methods(gh), ['GET', 'PUT', 'GET', 'PUT']);
  assert.deepEqual(gh.read('todos.json').items.map((t) => t.title).sort(), ['끼어든 것', '내 것']);
  assert.equal(pendingCount(d), 0);
});

test('409가 계속되면 재시도 3번 뒤 저장 못 함, dirty 유지', async () => {
  const gh = fakeGitHub();
  gh.write('todos.json', { schema: 1, updatedAt: 1, items: [] });
  const d = device(gh);
  d.add('내 것');
  for (let i = 0; i < 8; i++) gh.hooks.push((method) => (method === 'PUT' ? 409 : null));
  await d.sync.sync();
  assert.equal(methods(gh).filter((m) => m === 'PUT').length, 4);
  assert.match(d.sync.status().message, /저장 못 함/);
  assert.equal(pendingCount(d), 1);
});

test('401·403: 토큰 안내, 주기 동기화 중지, 메시지에 토큰 없음', async () => {
  for (const code of [401, 403]) {
    const gh = fakeGitHub();
    const d = device(gh);
    d.add('하나');
    gh.hooks.push(() => code);
    await d.sync.sync();
    await d.sync.poll();
    assert.equal(d.sync.status().kind, 'auth');
    assert.ok(!d.sync.status().message.includes(TOKEN));
    assert.equal(gh.calls.length, 1);
    assert.equal(pendingCount(d), 1);
  }
});

test('오프라인: 기기에 두고 연결되면 올림', async () => {
  const gh = fakeGitHub();
  const d = device(gh);
  d.add('하나');
  gh.hooks.push(() => 'offline');
  await d.sync.sync();
  assert.equal(d.sync.status().kind, 'offline');
  assert.equal(pendingCount(d), 1);
  await d.sync.sync();
  assert.equal(pendingCount(d), 0);
});

test('저장 중에 생긴 수정은 pending으로 남았다가 다음에 올라감', async () => {
  const gh = fakeGitHub();
  const d = device(gh);
  d.add('하나');
  gh.hooks.push(null, () => { d.add('둘'); });
  await d.sync.sync();
  assert.equal(pendingCount(d), 1);
  await d.sync.sync();
  assert.equal(gh.read('todos.json').items.length, 2);
});

test('읽을 수 없는 원격 파일은 덮어쓰지 않음', async () => {
  const gh = fakeGitHub();
  gh.write('todos.json', { schema: 2, items: [] });
  const d = device(gh);
  d.add('하나');
  await d.sync.sync();
  assert.deepEqual(methods(gh), ['GET']);
  assert.equal(d.sync.status().kind, 'error');
});

test('PATH를 바꾸면 기기 데이터도 분리', async () => {
  const gh = fakeGitHub();
  const d = device(gh);
  d.add('본 데이터');
  d.store.setSetting('path', 'todos-test.json');
  assert.deepEqual(d.titles(), []);
  d.add('시험');
  await d.sync.sync();
  assert.deepEqual(Object.keys(gh.files), ['todos-test.json']);
  assert.deepEqual(gh.read('todos-test.json').items.map((t) => t.title), ['시험']);
});

test('모아 저장: 연달아 고쳐도 PUT 1번', async () => {
  const gh = fakeGitHub();
  const d = device(gh);
  for (const t of ['a', 'b', 'c']) { d.add(t); d.sync.schedule(); }
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(methods(gh).filter((m) => m === 'PUT').length, 1);
});

test('깨진 기기 데이터는 덮어쓰지 않음', () => {
  const d = device(fakeGitHub());
  d.map.set('jejucj.todo.data:todos.json', '{broken');
  assert.throws(() => d.add('x'));
  assert.equal(d.map.get('jejucj.todo.data:todos.json'), '{broken');
});
