import test from 'node:test';
import assert from 'node:assert/strict';
import { createUndo } from '../src/core/history.js';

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
