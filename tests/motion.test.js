import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBackStack } from '../src/ui/back.js';
import { resist, shouldDismiss } from '../src/ui/motion.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

// 화면 목록과 history를 흉내 낸다. back()은 사용자의 뒤로 가기.
function setup() {
  const open = [];
  const entries = [null];
  let at = 0;
  let stack;
  const history = {
    get state() { return entries[at]; },
    pushState(state) { entries.splice(++at, Infinity, state); },
    go(n) { at += n; queueMicrotask(() => stack.pop()); },
  };
  const closed = [];
  stack = createBackStack({ history, count: () => open.length, closeTop: () => { closed.push(open.pop()); stack.sync(); } });
  const set = async (fn) => { fn(open); stack.sync(); await tick(); };
  const back = async () => { at--; stack.pop(); await tick(); };
  return { open, closed, set, back, depth: () => at };
}

test('뒤로 가기: 맨 위 것 하나만 닫는다', async () => {
  const t = setup();
  await t.set((o) => o.push('editor'));
  await t.set((o) => o.push('sheet'));
  assert.equal(t.depth(), 2);
  await t.back();
  assert.deepEqual([t.closed, t.open, t.depth()], [['sheet'], ['editor'], 1]);
  await t.back();
  assert.deepEqual([t.open, t.depth()], [[], 0]);
});

test('뒤로 가기: 화면의 버튼으로 닫으면 history도 함께 줄고 아무것도 더 닫지 않는다', async () => {
  const t = setup();
  await t.set((o) => o.push('search', 'editor', 'over'));
  await t.set((o) => o.splice(1));
  assert.deepEqual([t.depth(), t.closed, t.open], [1, [], ['search']]);
});

test('뒤로 가기: 닫고 바로 열면 칸을 새로 만들지 않는다', async () => {
  const t = setup();
  await t.set((o) => o.push('over'));
  await t.set((o) => { o.pop(); o.push('sheet'); });
  assert.deepEqual([t.depth(), t.closed], [1, []]);
});

test('뒤로 가기: history를 돌리는 중에 다시 열어도 맞춰진다', async () => {
  const t = setup();
  await t.set((o) => o.push('sheet'));
  t.open.pop();
  const closing = t.set(() => {});
  await Promise.resolve();
  t.open.push('settings');
  await closing;
  await tick();
  assert.deepEqual([t.depth(), t.closed, t.open], [1, [], ['settings']]);
});

test('끌어 닫기: 거리·속도 기준, 입력한 것이 있으면 저항', () => {
  assert.equal(resist(100, false), 100);
  assert.equal(resist(-100, false), -10);
  assert.equal(resist(100, true), 50);
  assert.equal(shouldDismiss(181, 600, 0, 0.3), true);
  assert.equal(shouldDismiss(179, 600, 0.4, 0.3), false);
  assert.equal(shouldDismiss(30, 600, 0.6, 0.3), true);
  assert.equal(shouldDismiss(10, 600, 2, 0.3), false);
  assert.equal(shouldDismiss(140, 390, 0, 0.35), true);
});

test('서비스워커 버전 v9, 움직임 줄임 설정', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.match(read('sw.js'), /todo-shell-v28/);
  assert.match(read('styles.css'), /prefers-reduced-motion:reduce\)\{\s*button,\.fab/);
  assert.match(read('src/ui/motion.js'), /prefers-reduced-motion: reduce/);
});
