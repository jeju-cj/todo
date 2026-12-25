// 첨부·메모·설정·공휴일·구글 일정. 가짜 fetch와 메모리 저장소만 쓴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isFilePath, MAX_BYTES, mergeAttachments, newAttachment, selectFiles, tooBig } from '../src/core/attach.js';
import { companion } from '../src/core/companion.js';
import { eventsOn, eventTime, eventRange, shownEvents } from '../src/core/gcal.js';
import { holidayName, holidayShort, HOLIDAYS, hasHolidayData } from '../src/core/holidays.js';
import { createItem, editItem } from '../src/core/items.js';
import { mergeDocs } from '../src/core/merge.js';
import { createMemo, editMemo, isEmptyMemo, mergeMemos, parseBody, previewOf, searchMemos, serializeBody, titleOf } from '../src/core/memos.js';
import { createStore } from '../src/storage/store.js';
import { createSync } from '../src/sync/engine.js';
import { createExtras } from '../src/sync/extras.js';
import { decodeBase64, encodeBase64, REPO_URL } from '../src/sync/github.js';

function fakeGitHub() {
  const gh = { files: {}, calls: [], version: 0, offline: false, failPut: null };
  const reply = (status, body, headers = {}) => ({ status, json: async () => body, headers: { get: (k) => headers[k.toLowerCase()] ?? null } });
  gh.json = (path) => JSON.parse(decodeBase64(gh.files[path].content));
  gh.write = (path, doc) => (gh.files[path] = { sha: `s${++gh.version}`, content: encodeBase64(JSON.stringify(doc)) });
  gh.fetch = async (url, init) => {
    if (gh.offline) throw new TypeError('network');
    const method = init.method ?? 'GET';
    if (url === REPO_URL.replace('/contents/', '')) return reply(200, {});
    const path = url.slice(REPO_URL.length);
    gh.calls.push(`${method} ${path}`);
    const file = gh.files[path];
    if (method === 'GET') {
      if (!file) return reply(404, {});
      return reply(200, { encoding: 'base64', content: file.content, sha: file.sha }, { etag: `"${file.sha}"` });
    }
    const body = JSON.parse(init.body);
    if (method === 'DELETE') { delete gh.files[path]; return reply(200, {}); }
    if (gh.failPut?.(path)) return reply(500, {});
    if (file && body.sha !== file.sha) return reply(body.sha ? 409 : 422, {});
    gh.files[path] = { sha: `s${++gh.version}`, content: body.content };
    return reply(file ? 200 : 201, { content: { sha: gh.files[path].sha } });
  };
  return gh;
}
function device(gh, { path, clock = { t: Date.now() } } = {}) {
  const map = new Map();
  const store = createStore({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) });
  store.setSetting('token', 'fake_token_for_tests');
  if (path) store.setSetting('path', path);
  const files = new Map();
  const blobs = { get: async (id) => files.get(id), put: async (id, b) => void files.set(id, b), delete: async (id) => void files.delete(id) };
  const extras = createExtras({ store, blobs, fetchFn: gh.fetch, now: () => clock.t });
  const sync = createSync({ store, fetchFn: gh.fetch, extras, now: () => clock.t, delay: 5 });
  return { store, sync, files, blobs, clock, map };
}

test('함께 쓰는 파일 경로: 시험 경로는 따로', () => {
  assert.equal(companion('todos.json', 'memos'), 'memos.json');
  assert.equal(companion('todos.json', 'files'), 'files/');
  assert.equal(companion('todos-test.json', 'settings'), 'settings-test.json');
  assert.equal(companion('a/todos-test.json', 'files'), 'a/files-test/');
  assert.equal(companion('other.json', 'gcal'), 'gcal-other.json');
});

test('첨부: 형식·개수·크기', () => {
  const f = (name) => ({ name });
  const r = selectFiles([f('a.jpg'), f('b.exe'), f('c.pdf'), f('d.hwp'), f('e.png')], 3);
  assert.deepEqual(r.ok.map((x) => x.name), ['a.jpg', 'c.pdf']);
  assert.deepEqual(r.messages, ['“b.exe”은 넣을 수 없는 형식이에요', '5개까지만 넣었어요. 2개는 빠졌어요']);
  assert.equal(tooBig('x.pdf', MAX_BYTES), '');
  assert.match(tooBig('x.pdf', 24 * 1048576), /24MB라 넣지 못했어요/);
});

test('첨부 경로는 첨부 폴더 안만 다룬다', () => {
  const a = newAttachment({ name: '사진.JPG', size: 1 }, 't1', 'todos.json', { id: 'a1' });
  assert.equal(a.path, 'files/t1/a1.jpg');
  assert.ok(isFilePath(a.path, 'todos.json'));
  for (const bad of ['todos.json', 'files/../todos.json', 'files-test/t1/a1.jpg', 'files/t1/a/b.jpg']) assert.ok(!isFilePath(bad, 'todos.json'), bad);
});

test('첨부는 id별로 합치고, 모르는 필드는 남는다', () => {
  const a = { id: 'a', addedAt: 1, at: 1 };
  assert.deepEqual(mergeAttachments([a], [{ ...a, deleted: true, at: 5 }, { id: 'b', addedAt: 2 }]).map((x) => [x.id, !!x.deleted]), [['a', true], ['b', false]]);
  const base = createItem({ area: 'work', title: '점검', duet: 'x' }, { id: 't1', now: 1000 });
  const mine = editItem(base, { attachments: [a] }, { now: 2000 });
  const theirs = editItem(base, { title: '점검2', attachments: [{ id: 'b', addedAt: 2, at: 2 }] }, { now: 3000 });
  const merged = mergeDocs({ items: [mine] }, { items: [theirs] });
  assert.equal(merged.doc.items[0].title, '점검2');
  assert.equal(merged.doc.items[0].duet, 'x');
  assert.equal(merged.doc.items[0].attachments.length, 2);
  assert.deepEqual(merged.ahead, ['t1']);
});

test('메모 본문 줄 표시와 제목·미리보기·검색', () => {
  const body = '## 상담 내용\n진열 위치 요청\n\n- [ ] 사진 보내기\n- [x] 행사안 전달';
  assert.equal(serializeBody(parseBody(body)), body);
  const memo = createMemo({ title: '', body, client: '거래처 C' }, { id: 'm1', now: 1 });
  assert.equal(titleOf(memo), '상담 내용');
  assert.equal(previewOf(memo), '진열 위치 요청');
  assert.equal(previewOf({ ...memo, title: '상담' }), '진열 위치 요청');
  assert.equal(searchMemos([memo], '행사안').length, 1);
  assert.equal(searchMemos([memo], '거래처 c').length, 1);
  assert.equal(searchMemos([memo], '냉장고').length, 0);
  assert.ok(isEmptyMemo({ title: ' ', body: '\n- [ ] ', attachments: [] }));
});

test('메모를 두 곳에서 고치면 진 쪽이 충돌 사본으로 남고, 다시 합쳐도 늘지 않는다', () => {
  const memo = createMemo({ title: '상담', body: '처음' }, { id: 'm1', now: 1000 });
  const mine = editMemo(memo, { body: '폰에서' }, { now: 2000 });
  const theirs = editMemo(memo, { body: 'PC에서' }, { now: 3000 });
  const opt = { pending: { m1: 1 }, base: { m1: 1000 } };
  const r = mergeMemos({ memos: [mine] }, { memos: [theirs] }, opt);
  assert.deepEqual(r.doc.memos.map((m) => [m.title, m.body]), [['상담', 'PC에서'], ['상담 (충돌 사본)', '폰에서']]);
  assert.equal(mergeMemos({ memos: [mine] }, { memos: r.doc.memos }, opt).doc.memos.length, 2);
  assert.equal(mergeMemos({ memos: [memo] }, { memos: [theirs] }, { base: { m1: 1000 } }).doc.memos.length, 1);
  assert.equal(mergeMemos({ memos: [mine] }, { memos: [memo] }, opt).doc.memos.length, 1);
});

test('공휴일: 음력 명절과 대체공휴일', () => {
  assert.equal(holidayName('2026-02-17'), '설날');
  assert.equal(holidayName('2026-09-25'), '추석');
  assert.equal(holidayShort('2027-02-09'), '대체휴일');
  assert.equal(holidayName('2026-05-01'), '노동절');
  assert.equal(holidayName('2026-12-24'), '');
  assert.equal(Object.keys(HOLIDAYS).filter((d) => d.startsWith('2026')).length, 22);
  assert.ok(hasHolidayData(2027) && !hasHolidayData(2028));
});

test('구글 일정: 여러 날, 시간 표기, 달력 끄기', () => {
  const events = [
    { title: '회의', start: '2026-12-23T14:00', end: '2026-12-23T15:00', calendarId: 'a' },
    { title: '행사', start: '2026-12-22', end: '2026-12-24', allDay: true, calendarId: 'a' },
    { title: '휴일', start: '2026-12-25', end: '2026-12-25', allDay: true, calendarId: 'h' },
  ];
  assert.deepEqual(eventsOn(events, '2026-12-23').map((e) => e.title), ['행사', '회의']);
  assert.equal(eventTime(events[0]), '오후 2:00');
  assert.equal(eventRange(events[0]), '오후 2:00 - 오후 3:00');
  const doc = { calendars: [{ id: 'a', name: '내 일정' }, { id: 'h', name: '대한민국의 휴일' }], events };
  assert.equal(shownEvents(doc, {}).length, 2);
  assert.equal(shownEvents(doc, { a: false, h: true }).length, 1);
});

test('동기화: 첨부를 올리고, 메모·설정이 다른 기기에 전달되고, 지우면 파일도 지운다', async () => {
  const gh = fakeGitHub();
  const clock = { t: Date.now() };
  const phone = device(gh, { clock });
  const att = newAttachment({ name: 'a.pdf', size: 3 }, 't1', 'todos.json', { id: 'a1', now: clock.t });
  phone.store.put(createItem({ area: 'work', title: '점검', attachments: [att] }, { id: 't1' }));
  await phone.blobs.put('a1', new Blob(['abc']));
  phone.store.setFileState('a1', 'wait');
  phone.store.putMemo(createMemo({ title: '상담' }, { id: 'm1' }));
  phone.store.setShared({ startView: '메모' });
  await phone.sync.sync();
  assert.equal(phone.sync.status().kind, 'ok');
  assert.equal(decodeBase64(gh.files['files/t1/a1.pdf'].content), 'abc');
  assert.equal(phone.store.fileState('a1'), undefined);
  assert.equal(gh.json('memos.json').memos.length, 1);
  assert.equal(gh.json('settings.json').startView, '메모');
  assert.ok(gh.calls.indexOf('PUT files/t1/a1.pdf') < gh.calls.indexOf('PUT todos.json'));

  const pc = device(gh, { clock });
  await pc.sync.sync();
  assert.equal(pc.store.startView(), '메모');
  assert.equal(pc.store.getMemo('m1').title, '상담');

  pc.store.put(editItem(pc.store.get('t1'), { attachments: [{ ...att, deleted: true, at: clock.t }] }));
  await pc.sync.sync();
  assert.ok(gh.files['files/t1/a1.pdf'], '되돌리기 시간 안에는 남는다');
  clock.t += 20000;
  await pc.sync.sync();
  assert.equal(gh.files['files/t1/a1.pdf'], undefined);
});

test('동기화: 업로드 실패는 표시만 하고 할 일은 저장, 오프라인은 대기', async () => {
  const gh = fakeGitHub();
  const phone = device(gh);
  const att = newAttachment({ name: 'a.pdf', size: 3 }, 't1', 'todos.json', { id: 'a1' });
  phone.store.put(createItem({ area: 'work', title: '점검', attachments: [att] }, { id: 't1' }));
  await phone.blobs.put('a1', new Blob(['abc']));
  phone.store.setFileState('a1', 'wait');
  gh.offline = true;
  await phone.sync.sync();
  assert.equal(phone.store.fileState('a1'), 'wait');
  gh.offline = false;
  gh.failPut = (p) => p.startsWith('files/');
  await phone.sync.sync();
  assert.equal(phone.store.fileState('a1'), 'fail');
  assert.equal(gh.json('todos.json').items.length, 1);
});

test('시험 경로를 쓰면 본 파일을 건드리지 않고, gcal은 읽기만 한다', async () => {
  const gh = fakeGitHub();
  gh.write('gcal-test.json', { schema: 1, events: [{ title: '가짜 일정', start: '2026-12-23', end: '2026-12-23', allDay: true }] });
  const d = device(gh, { path: 'todos-test.json' });
  d.store.putMemo(createMemo({ title: '시험' }, { id: 'm1' }));
  d.store.setShared({ startView: '업무' });
  await d.sync.sync();
  assert.deepEqual(Object.keys(gh.files).sort(), ['gcal-test.json', 'memos-test.json', 'settings-test.json']);
  assert.equal(d.store.box('gcal').doc.events.length, 1);
  assert.ok(!gh.calls.includes('PUT gcal-test.json'));
});

test('오늘의 한마디: 100개 이상, 60자 이내, 중복 없음, 날짜마다 하나', async () => {
  const { QUOTES, quoteFor } = await import('../src/core/quotes.js');
  assert.ok(QUOTES.length >= 100, String(QUOTES.length));
  assert.equal(new Set(QUOTES.map((q) => q.text)).size, QUOTES.length);
  assert.deepEqual(QUOTES.filter((q) => q.text.length > 60), []);
  assert.equal(quoteFor('2026-12-23'), quoteFor('2026-12-23'));
  const first = Math.ceil(20454 / QUOTES.length) * QUOTES.length; // 한 바퀴가 시작하는 날
  const start = first * 86400000;
  const seen = new Set(Array.from({ length: QUOTES.length }, (_, i) => quoteFor(new Date(start + i * 86400000).toISOString().slice(0, 10))));
  assert.equal(seen.size, QUOTES.length, '한 바퀴 동안 겹치지 않는다');
});

test('오늘의 한마디: 순서는 목록과 상관없이 섞이고 바퀴마다 다르다', async () => {
  const { pickIndex } = await import('../src/core/quotes.js');
  const n = 197;
  const round = (c) => Array.from({ length: n }, (_, i) => pickIndex(c * n + i, 0, n));
  const a = round(104);
  assert.equal(new Set(a).size, n);
  assert.notDeepEqual(a, round(105));
  const steps = new Set(a.slice(1).map((v, i) => (v - a[i] + n) % n));
  assert.ok(steps.size > 80, `간격이 일정하면 안 된다: ${steps.size}`);
  const day = 104 * n;
  const taps = Array.from({ length: n }, (_, k) => pickIndex(day, k, n));
  assert.equal(new Set(taps).size, n, '다음 문구를 눌러도 겹치지 않는다');
  assert.ok(taps.filter((v, i) => i && v === taps[i - 1] + 1).length < 8, '다음 문구가 목록의 다음 줄이 아니다');
});

test('오늘의 한마디: 고전 명언은 없고, 일본 카피는 원문과 광고주를 두 줄로', async () => {
  const { QUOTES } = await import('../src/core/quotes.js');
  const classic = /논어|도덕경|맹자|순자|중용|대학|손자병법|사기|명심보감/;
  assert.deepEqual(QUOTES.filter((q) => classic.test(q.source)), []);
  assert.deepEqual(QUOTES.filter((q) => ['티끌 모아 태산', '시작이 반이다', '개똥도 약에 쓰려면 없다'].includes(q.text)), [], '속담은 넣지 않는다');
  const films = QUOTES.filter((q) => q.source.includes('\n영화 「'));
  assert.equal(films.length, 29, '영화 대사: 원문 줄과 「작품」 줄');
  assert.equal(QUOTES.filter((q) => q.source.startsWith('영화 「')).length, 3, '한국 영화는 원문 줄 없이');
  const ads = QUOTES.filter((q) => q.source.includes('\n') && !films.includes(q));
  assert.equal(ads.length, 52);
  assert.deepEqual(ads.filter((q) => !/[぀-ヿ一-鿿]/.test(q.source.split('\n')[0])), []);
});

test('시작 화면 한마디는 명조: 글꼴을 함께 싣고, 문구의 글자를 모두 담는다', async () => {
  const { readFileSync, statSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const css = read('styles.css');
  assert.match(css, /@font-face\{font-family:"Hanmadi Myeongjo";src:url\(fonts\/myeongjo\.woff2\)/);
  assert.match(css, /#splash\{[^}]*font-family:"Hanmadi Myeongjo",[^}]*serif/);
  assert.ok(read('sw.js').includes("'./fonts/myeongjo.woff2'"), '오프라인에서도 보이게');
  assert.ok(statSync(new URL('../fonts/myeongjo.woff2', import.meta.url)).size < 400000);
  const has = new Set(read('fonts/myeongjo.txt'));
  const { QUOTES } = await import('../src/core/quotes.js');
  const used = [...new Set(QUOTES.map((q) => q.text + q.source).join('').replaceAll('\n', ''))];
  assert.deepEqual(used.filter((c) => !has.has(c)), [], 'fonts/make.sh를 다시 실행한다');
  assert.match(read('fonts/OFL.txt'), /Open Font License/i);
});
