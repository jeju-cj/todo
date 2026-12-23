import test from 'node:test';
import assert from 'node:assert/strict';
import { changeSpot, createUndo, pickVersions } from '../src/core/history.js';
import { fileAt, listCommits } from '../src/sync/github.js';
import { isEmptyMemo, linkable, linkedMemos, linksOfMemo, moveLine, parseBody, serializeBody, unlinkPatches } from '../src/core/memos.js';
import { planImport } from '../src/core/backup.js';

const s = (t) => ({ title: '', lines: [{ type: 'text', done: false, text: t }] });

test('되돌리기: 이어 친 글자는 한 단계, 쉬면 새 단계', () => {
  const u = createUndo(s(''));
  u.record(s('가'), { key: '0', now: 0 });
  u.record(s('가나'), { key: '0', now: 500 });
  u.record(s('가나다'), { key: '0', now: 2000 });
  assert.deepEqual(u.undo(), s('가나'));
  assert.deepEqual(u.undo(), s(''));
  assert.equal(u.undo(), null);
  assert.deepEqual(u.redo(), s('가나'));
  u.record(s('라'), { key: null, now: 3000 });
  assert.equal(u.canRedo(), false);
});

test('되돌리기: 100단계까지, reset이면 비운다', () => {
  const u = createUndo(s('0'));
  for (let i = 1; i <= 150; i++) u.record(s(String(i)), { key: null, now: i });
  let n = 0;
  while (u.undo()) n++;
  assert.equal(n, 100);
  u.reset(s('x'));
  assert.deepEqual([u.canUndo(), u.canRedo()], [false, false]);
});

test('되돌리기: 넘긴 줄을 나중에 고쳐도 기록은 그대로', () => {
  const state = s('가');
  const u = createUndo(state);
  state.lines[0].text = '바뀜';
  u.record(state, { key: null, now: 1 });
  assert.equal(u.undo().lines[0].text, '가');
});

test('되돌리기: 내용이 그대로면 단계를 만들지 않는다', () => {
  const u = createUndo(s('가'));
  u.record(s('가'), { key: null, now: 1 });
  assert.equal(u.canUndo(), false);
});

test('줄 옮기기: 보낸 표시가 따라가고 끝에서는 null', () => {
  const lines = parseBody('가\n- [ ] 나 [→할 일](task:t1)');
  const out = moveLine(lines, 1, -1);
  assert.equal(serializeBody(out.lines), '- [ ] 나 [→할 일](task:t1)\n가');
  assert.equal(out.focus, 0);
  assert.equal(moveLine(lines, 0, -1), null);
  assert.equal(moveLine(lines, 1, 1), null);
  assert.equal(serializeBody(lines), '가\n- [ ] 나 [→할 일](task:t1)', '원본은 그대로');
});

const m = (id, extra) => ({ id, title: id, body: '', client: '', deleted: false, updatedAt: 1, createdAt: 1, ...extra });

test('연결: 역방향을 계산하고 잘못된 값·삭제 메모는 뺀다', () => {
  const all = [m('a', { links: ['b', 'a', 'b', 7, 'gone', 'd'] }), m('b'), m('c', { links: ['a'] }), m('d', { deleted: true }), m('e', { links: 'a' })];
  assert.deepEqual(linksOfMemo(all[0]), ['b', 'gone', 'd']);
  assert.deepEqual(linkedMemos(all, 'a').map((x) => [x.memo.id, x.back]), [['b', false], ['c', true]]);
  assert.deepEqual(linkable(all, 'a', '').map((x) => x.id), ['e']);
  assert.deepEqual(unlinkPatches(all, 'a', 'c'), [{ id: 'c', links: [] }]);
});

test('연결만 있는 메모는 빈 메모가 아니다', () => {
  assert.equal(isEmptyMemo(m('a', { title: '', links: ['b'] })), false);
  assert.equal(isEmptyMemo(m('a', { title: '' })), true);
});

test('백업 가져오기: links의 틀린 값은 버린다', () => {
  const backup = { memos: [m('a', { links: ['b', 3, '../x'] }), m('f', { links: 'b' })] };
  const { add } = planImport([], backup, { dataPath: 'todos.json' });
  assert.deepEqual(add.map((x) => x.links), [['b'], undefined]);
});

const snapAt = (at, body) => ({ at, memo: body === null ? null : { title: 't', body, date: null, client: '' } });

test('이전 버전: 내용이 바뀐 시점만, 지금 내용은 빼고', () => {
  const snapshots = [snapAt(60, '지금'), snapAt(50, 'B'), snapAt(40, 'B'), snapAt(30, null), snapAt(20, 'A'), snapAt(10, null)];
  const out = pickVersions(snapshots, { title: 't', body: '지금', date: null, client: '' });
  assert.deepEqual(out.map((v) => [v.at, v.body]), [[40, 'B'], [20, 'A']]);
  assert.deepEqual(Object.keys(out[0]), ['at', 'title', 'body', 'date', 'client']);
});

const reply = (status, body) => ({ status, json: async () => body });

test('커밋 목록: 20개씩, 시각은 ms', async () => {
  let seen;
  const out = await listCommits(async (url, init) => {
    seen = [url, init.headers.Authorization];
    return reply(200, [{ sha: 'abc', commit: { committer: { date: '2026-12-22T08:40:00Z' } } }]);
  }, { token: 't', path: 'memos.json', page: 2 });
  assert.deepEqual(seen, ['https://api.github.com/repos/jeju-cj/todo-data/commits?path=memos.json&per_page=20&page=2', 'Bearer t']);
  assert.deepEqual(out, [{ sha: 'abc', at: Date.parse('2026-12-22T08:40:00Z') }]);
});

test('특정 시점 파일: 없거나 깨졌으면 null, 권한 오류는 던진다', async () => {
  let seen;
  const get = (res) => fileAt(async (url, init) => { seen = [url, init.headers.Accept]; return res; }, { token: 't', path: 'memos.json', ref: 'abc' });
  assert.deepEqual(await get(reply(200, { memos: [] })), { memos: [] });
  assert.ok(seen[0].endsWith('/contents/memos.json?ref=abc'));
  assert.equal(seen[1], 'application/vnd.github.raw+json');
  assert.equal(await get(reply(404)), null);
  assert.equal(await get({ status: 200, json: async () => { throw new SyntaxError(); } }), null);
  await assert.rejects(get(reply(401)), (e) => e.kind === 'auth');
});

const st = (body, title = '') => ({ title, lines: parseBody(body) });

test('되돌린 뒤 커서는 고쳤던 자리로', () => {
  const spot = (from, to) => changeSpot(st(from), st(to));
  assert.deepEqual(spot('aXYbcd', 'abcd'), { line: 0, caret: 1 }, '줄 가운데 입력');
  assert.deepEqual(spot('oneXY\n\ntwo', 'oneXY\ntwo'), { line: 0, caret: 5 }, '줄 끝 엔터');
  assert.deepEqual(spot('one\ntwo', 'onetwo'), { line: 0, caret: 3 }, '줄 나누기');
  assert.deepEqual(spot('onetwo', 'one\ntwo'), { line: 1, caret: 0 }, '줄 합치기');
  assert.deepEqual(changeSpot(st('가', '제목X'), st('가', '제목')), { line: 'title', caret: 2 });
  assert.equal(spot('가', '가'), null);
});
