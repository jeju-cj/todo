// 메모 2단계(design/MEMO3.md). 가짜 데이터와 가짜 fetch만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newAttachment } from '../src/core/attach.js';
import { makeBackup, planImport, readBackup } from '../src/core/backup.js';
import {
  copyText, createMemo, expiredTrash, isBlankBody, linksOf, mergeMemos, nextContactOf, parseBody, purgeMemos, readDate,
  restoreMemo, serializeBody, trashMemo, trashedMemos, wipeMemo,
} from '../src/core/memos.js';
import { createStore } from '../src/storage/store.js';
import { createSync } from '../src/sync/engine.js';
import { createExtras } from '../src/sync/extras.js';
import { decodeBase64, encodeBase64, REPO_URL } from '../src/sync/github.js';

const DAY = 86400000;
const T0 = Date.UTC(2026, 11, 23);

function fakeGitHub() {
  const gh = { files: {}, version: 0 };
  const reply = (status, body) => ({ status, json: async () => body, headers: { get: () => null } });
  gh.memos = () => JSON.parse(decodeBase64(gh.files['memos.json'].content)).memos;
  gh.fetch = async (url, init) => {
    const method = init.method ?? 'GET';
    if (url === REPO_URL.replace('/contents/', '')) return reply(200, {});
    const path = url.slice(REPO_URL.length);
    const file = gh.files[path];
    if (method === 'GET') return file ? reply(200, { encoding: 'base64', content: file.content, sha: file.sha }) : reply(404, {});
    const body = JSON.parse(init.body);
    if (method === 'DELETE') { delete gh.files[path]; return reply(200, {}); }
    if (file && body.sha !== file.sha) return reply(body.sha ? 409 : 422, {});
    gh.files[path] = { sha: `s${++gh.version}`, content: body.content };
    return reply(file ? 200 : 201, { content: { sha: gh.files[path].sha } });
  };
  return gh;
}
function device(gh, clock) {
  const map = new Map();
  const store = createStore({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) });
  store.setSetting('token', 'fake_token_for_tests');
  const local = new Map();
  const blobs = { get: async (id) => local.get(id), put: async (id, b) => void local.set(id, b), delete: async (id) => void local.delete(id) };
  const extras = createExtras({ store, blobs, fetchFn: gh.fetch, now: () => clock.t });
  const sync = createSync({ store, extras, fetchFn: gh.fetch, now: () => clock.t });
  return { store, sync, local };
}
// 사진 한 장(본문)과 파일 하나가 붙은 메모를 올려 둔다.
async function withFiles() {
  const gh = fakeGitHub();
  const clock = { t: T0 };
  const a = device(gh, clock);
  const photo = newAttachment({ name: 'p.jpg', size: 1 }, 'm1', 'todos.json', { id: 'p1', now: T0 });
  const doc = newAttachment({ name: 'd.pdf', size: 1 }, 'm1', 'todos.json', { id: 'd1', now: T0 });
  for (const att of [photo, doc]) { a.local.set(att.id, new Blob(['x'])); a.store.setFileState(att.id, 'wait'); }
  a.store.putMemo(createMemo({ title: '상담', body: '![사진](att:p1)', attachments: [photo, doc] }, { now: T0, id: 'm1' }));
  await a.sync.sync();
  assert.ok(gh.files[photo.path] && gh.files[doc.path]);
  return { gh, clock, a, photo, doc };
}

test('휴지통에 있는 동안은 첨부·본문 사진 파일을 지우지 않고, 복구하면 그대로', async () => {
  const { gh, clock, a, photo, doc } = await withFiles();
  a.store.putMemo(trashMemo(a.store.getMemo('m1'), { now: clock.t }));
  clock.t += 29 * DAY;
  await a.sync.sync();
  assert.ok(gh.files[photo.path] && gh.files[doc.path]);
  assert.equal(gh.memos()[0].trashedAt, T0);
  a.store.putMemo(restoreMemo(a.store.getMemo('m1'), { now: clock.t }));
  await a.sync.sync();
  assert.equal(gh.memos()[0].deleted, false);
  assert.equal(gh.memos()[0].trashedAt, null);
  assert.ok(gh.files[photo.path]);
});

test('30일 지난 휴지통: 완전 삭제로 바꿔 파일을 지운 뒤, 30일 뒤에 표시를 정리', async () => {
  const { gh, clock, a, photo, doc } = await withFiles();
  a.store.putMemo(trashMemo(a.store.getMemo('m1'), { now: clock.t }));
  await a.sync.sync();
  clock.t += 31 * DAY;
  await a.sync.sync();
  const [wiped] = gh.memos();
  assert.deepEqual([wiped.deleted, wiped.trashedAt, wiped.title, wiped.body], [true, null, '', '']);
  assert.ok(wiped.attachments.every((x) => x.deleted));
  clock.t += 11000;
  await a.sync.sync();
  assert.equal(gh.files[photo.path], undefined);
  assert.equal(gh.files[doc.path], undefined);
  clock.t += 31 * DAY;
  a.store.putMemo(createMemo({ title: '다른 메모' }, { now: clock.t, id: 'm2' }));
  await a.sync.sync();
  assert.deepEqual(gh.memos().map((m) => m.id), ['m2']);
});

test('완전 삭제(바로)도 파일을 지운다. 휴지통 메모는 오래돼도 purge가 빼지 않는다', async () => {
  const { gh, clock, a, photo } = await withFiles();
  a.store.putMemo(wipeMemo(trashMemo(a.store.getMemo('m1'), { now: clock.t }), { now: clock.t }));
  clock.t += 11000;
  await a.sync.sync();
  assert.equal(gh.files[photo.path], undefined);
  const old = trashMemo(createMemo({ title: '옛것' }, { now: 1, id: 'm9' }), { now: 2 });
  assert.equal(purgeMemos([old], 100 * DAY).length, 1);
  assert.equal(expiredTrash([old], 100 * DAY).length, 1);
  assert.equal(trashedMemos([old]).length, 1);
});

test('다른 기기에서 복구했으면 30일 정리보다 먼저 받아 덮지 않는다', async () => {
  const { gh, clock, a, photo } = await withFiles();
  const b = device(gh, clock);
  a.store.putMemo(trashMemo(a.store.getMemo('m1'), { now: clock.t }));
  await a.sync.sync();
  await b.sync.sync();
  clock.t += 20 * DAY;
  a.store.putMemo(restoreMemo(a.store.getMemo('m1'), { now: clock.t }));
  await a.sync.sync();
  clock.t += 20 * DAY;
  await b.sync.sync();
  assert.equal(b.store.getMemo('m1').deleted, false);
  assert.equal(gh.memos()[0].title, '상담');
  assert.ok(gh.files[photo.path]);
});

test('한쪽은 휴지통, 다른 쪽은 수정: 최신이 이기고 수정본은 사본', () => {
  const memo = createMemo({ title: '가', body: '원래' }, { now: 1000, id: 'm1' });
  const edited = { ...memo, body: '고침', updatedAt: 2000 };
  const binned = trashMemo(memo, { now: 3000 });
  const out = mergeMemos({ memos: [edited] }, { memos: [binned] }, { pending: { m1: 1 }, base: { m1: 1000 }, now: 4000 });
  assert.equal(out.doc.memos.find((m) => m.id === 'm1').trashedAt, 3000);
  assert.equal(out.doc.memos.find((m) => m.id !== 'm1').body, '고침');
  // 살아난 쪽이 이기면 옛 삭제 시각은 지운다
  const revived = mergeMemos({ memos: [{ ...memo, updatedAt: 5000 }] }, { memos: [binned] }, { now: 6000 });
  assert.equal(revived.doc.memos[0].trashedAt ?? null, null);
});

test('날짜 인식: 세 가지 모양, 연도는 메모 날짜 이후 첫 날, 지난 날은 제안 안 함', () => {
  assert.equal(readDate('12월 28일', '2026-12-23'), '2026-12-28');
  assert.equal(readDate('다음 주 12/28 방문', '2026-12-23'), '2026-12-28');
  assert.equal(readDate('1/5', '2026-12-23'), '2027-01-05');
  assert.equal(readDate('12/23', '2026-12-23'), '2026-12-23');
  assert.equal(readDate('2027-01-05', '2026-12-23'), '2027-01-05');
  assert.equal(readDate('2/29', '2026-12-23'), '2028-02-29');
  for (const no of ['13/40', '2027-13-01', '1.5', '다음 주', '12/28/2026', '24/7']) assert.equal(readDate(no, '2026-12-23'), null, no);
  const lines = parseBody('## 다음 연락일\n\n12/28\n## 기타\n1/1');
  assert.deepEqual(nextContactOf(lines, '2026-12-23', '2026-12-23'), { line: 2, date: '2026-12-28' });
  assert.equal(nextContactOf(lines, '2026-12-01', '2026-12-29'), null);
  assert.equal(nextContactOf(parseBody('## 다음 연락일\n\n## 기타\n1/1'), '2026-12-23', '2026-12-23'), null);
  assert.equal(nextContactOf(parseBody('12/28'), '2026-12-23', '2026-12-23'), null);
});

test('글머리표: 체크를 먼저 보고, 글자 그대로 되돌린다', () => {
  const body = '- [ ] 할 것\n- 점 하나\n- \n-5도';
  const lines = parseBody(body);
  assert.deepEqual(lines.map((l) => l.type), ['check', 'bullet', 'bullet', 'text']);
  assert.equal(serializeBody(lines), body);
  assert.equal(isBlankBody(parseBody('- ')), false);
});

test('전체 복사: 표시를 읽는 글자로', () => {
  const body = '## 용건\n- 진열\n- [ ] 전화 [→할 일](task:t1)\n- [x] 끝\n![사진](att:p1)\n';
  assert.equal(copyText({ title: '상담', body }), '상담\n\n용건\n• 진열\n☐ 전화\n☑ 끝\n(사진)');
});

test('주소: http·https만, 끝의 문장 부호는 뺀다', () => {
  assert.deepEqual(linksOf('안내 https://www.example.com/a?b=1. (http://map.example.com/)').map((u) => [u.host, u.rest]),
    [['www.example.com', '/a?b=1'], ['map.example.com', '']]);
  assert.equal(linksOf('https://ex.com/가_(나)')[0].href, new URL('https://ex.com/가_(나)').href);
  assert.equal(linksOf('javascript:alert(1) ftp://a.b [이름](https://) ').length, 0);
  assert.equal(linksOf('https://safe.example.com@evil.example.com/')[0].host, 'evil.example.com');
});

test('백업: 살아 있는 메모만, 형식 확인', () => {
  const live = { ...createMemo({ title: '가' }, { id: 'a' }), attachments: [{ id: 'x', deleted: true }], extra: 1 };
  const out = makeBackup([live, trashMemo(createMemo({ title: '나' }, { id: 'b' }))], 5);
  assert.deepEqual([out.type, out.schema, out.exportedAt, out.memos.length], ['todo-memo-backup', 1, 5, 1]);
  assert.deepEqual([out.memos[0].attachments, out.memos[0].extra], [[], 1]);
  assert.equal(readBackup(JSON.stringify(out)).memos.length, 1);
  for (const bad of ['x', '{}', '{"type":"todo-memo-backup","schema":2,"memos":[]}', 'null']) assert.throws(() => readBackup(bad), RangeError, bad);
});

test('백업 가져오기: 없는 것과 완전히 지워진 것만 더하고, 있는 것·휴지통은 그대로', () => {
  const now = 10 * DAY;
  const att = (id, path = `files/m/${id}.pdf`) => ({ id, name: `${id}.pdf`, path, addedAt: 1, at: 1 });
  const have = [
    createMemo({ title: '지금 것' }, { now: 5, id: 'alive' }),
    trashMemo(createMemo({ title: '휴지통' }, { now: 5, id: 'bin' }), { now: 6 }),
    wipeMemo(createMemo({ title: '지움', attachments: [att('g1')] }, { now: 5, id: 'gone' }), { now: now + 100 }),
  ];
  const backup = readBackup(JSON.stringify({ type: 'todo-memo-backup', schema: 1, exportedAt: 1, memos: [
    { id: 'alive', title: '옛 것', updatedAt: 1 }, { id: 'bin', title: '옛 것' },
    { id: 'gone', title: '되살림', attachments: [att('g1')], updatedAt: 1 },
    { id: 'new', title: '<b>글자</b>', body: 7, date: 'x', trashedAt: 3, deleted: true, mystery: { a: 1 }, updatedAt: 4,
      attachments: [att('ok'), att('out', 'todos.json'), att('rm'), att('up', 'files/../todos.json')] },
    { id: 'new', title: '중복' }, { id: '../x', title: '이상한 id' }, null,
  ] }));
  const plan = planImport(have, backup, { dataPath: 'todos.json', removed: { 'files/m/rm.pdf': true }, now });
  assert.deepEqual([plan.add.map((m) => m.id), plan.trashed, plan.kept], [['gone', 'new'], 1, 1]);
  const [gone, fresh] = plan.add;
  assert.ok(gone.updatedAt > have[2].updatedAt);
  assert.equal(gone.attachments[0].deleted, true);
  assert.deepEqual([fresh.title, fresh.body, fresh.date, fresh.deleted, fresh.trashedAt, fresh.updatedAt], ['<b>글자</b>', '', null, false, null, 4]);
  assert.deepEqual(fresh.mystery, { a: 1 });
  assert.deepEqual(fresh.attachments.map((a) => [a.id, a.deleted]), [['ok', false], ['rm', true]]);
});
