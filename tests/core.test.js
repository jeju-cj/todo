import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, isValidDate, localDate } from '../src/core/dates.js';
import { anchorDay, nextDue } from '../src/core/recurrence.js';
import { completeItem, createItem, editItem, removeItem, reopenItem } from '../src/core/items.js';
import { dueBuckets, groupByClient, isChecked, onDay, todayView } from '../src/core/filters.js';
import { mergeDocs, TOMBSTONE_MS } from '../src/core/merge.js';

const now = new Date(2026, 11, 23, 8, 0).getTime();
const today = '2026-12-23';
const make = (id, extra = {}) => createItem({ area: 'work', title: id, ...extra }, { now, id });
const life = (id, extra) => make(id, { area: 'life', ...extra });

test('날짜: 윤년·연말·현지 날짜', () => {
  assert.ok(isValidDate('2028-02-29'));
  assert.ok(!isValidDate('2027-02-29'));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(localDate(new Date(2027, 0, 1, 0, 5)), '2027-01-01');
});

test('다음 차례: 매일·평일·매주·요일 지정', () => {
  assert.equal(nextDue({ repeat: 'daily', due: '2026-12-31' }, '2026-12-31'), '2027-01-01');
  assert.equal(nextDue({ repeat: 'weekdays', due: '2026-12-25' }, '2026-12-25'), '2026-12-28'); // 금 → 월
  assert.equal(nextDue({ repeat: 'weekly', due: today }, today), '2026-12-30');
  assert.equal(nextDue({ repeat: 'weekly', weekdays: [0, 3], due: today }, today), '2026-12-27');
});

test('밀린 차례는 건너뛰고 오늘 뒤로', () => {
  assert.equal(nextDue({ repeat: 'daily', due: '2026-12-01' }, today), '2026-12-24');
  assert.equal(nextDue({ repeat: 'weekly', due: '2026-12-07' }, today), '2026-12-28'); // 월요일 유지
  assert.equal(nextDue({ repeat: 'monthly', due: '2026-10-25' }, today), '2026-12-25');
});

test('매월 31일: 말일로 당겼다가 31일로 복귀 (monthDay)', () => {
  let t = life('rent', { repeat: 'monthly', due: '2027-01-31' });
  const seen = [];
  for (let i = 0; i < 4; i++) {
    t = completeItem(t, { now: new Date(`${t.due}T12:00:00`).getTime() });
    seen.push(t.due);
  }
  assert.deepEqual(seen, ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  assert.equal(t.monthDay, 31);
});

test('매월: 윤년, 다른 곳에서 마감일만 옮긴 경우', () => {
  assert.equal(nextDue({ repeat: 'monthly', monthDay: 31, due: '2028-01-31' }, '2028-01-31'), '2028-02-29');
  assert.equal(anchorDay({ monthDay: 31, due: '2027-03-15' }), 15);
});

test('반복 완료는 done=false, due 이동, lastDone 기록', () => {
  const t = life('pill', { repeat: 'daily' });
  const done = completeItem(t, { now: now + 1 });
  assert.deepEqual([done.done, done.due, done.lastDone, done.updatedAt], [false, '2026-12-24', today, now + 1]);
  assert.ok(!isChecked(done));
});

test('완료 취소, 앞선 시계의 항목도 내 수정이 이김', () => {
  const t = completeItem(make('a'), { now });
  assert.equal(reopenItem(t, { now: now + 1 }).done, false);
  assert.equal(editItem({ ...t, updatedAt: now + 999 }, { title: 'b' }, { now }).updatedAt, now + 1000);
});

test('업무도 반복 가능, 매월은 새 마감일의 날짜를 따름', () => {
  const t = make('w', { repeat: 'monthly', due: '2027-01-31' });
  assert.equal(t.repeat, 'monthly');
  assert.equal(editItem(t, { due: '2027-03-15' }, { now }).monthDay, 15);
  assert.equal(editItem(t, { title: 'x' }, { now }).monthDay, 31);
});

test('일반 완료·삭제, 모르는 필드 보존', () => {
  const t = { ...make('a', { due: today }), memo2: 'x' };
  assert.equal(completeItem(t, { now }).done, true);
  assert.equal(completeItem(t, { now }).memo2, 'x');
  assert.equal(editItem(t, { title: '새 제목' }, { now }).memo2, 'x');
  assert.equal(removeItem(t, { now: now + 5 }).deleted, true);
});

test('입력 검사와 일정', () => {
  assert.throws(() => make('x', { title: ' ' }));
  assert.throws(() => make('x', { area: 'etc' }));
  assert.throws(() => make('x', { due: '2027-02-30' }));
  assert.equal(life('y', { repeat: 'weekly', weekdays: [0, 3] }).due, today);
  assert.equal(life('y', { repeat: 'weekly', weekdays: [1] }).due, '2026-12-28');
  assert.equal(life('y', { repeat: 'monthly', monthDay: 25 }).due, '2026-12-25');
  assert.equal(life('y', { repeat: 'weekdays', due: '2026-12-26' }).due, '2026-12-28');
});

test('제목만 고치면 일정은 그대로', () => {
  const t = { ...life('z', { repeat: 'weekly', weekdays: [1], due: '2026-12-28' }), due: '2026-12-29' };
  assert.equal(editItem(t, { title: '고침', due: '2026-12-29', repeat: 'weekly', weekdays: [1] }, { now }).due, '2026-12-29');
});

const items = [
  make('late', { due: '2026-12-21', client: '거래처 A' }),
  make('today', { due: today, client: '거래처 B' }),
  make('tomorrow', { due: '2026-12-24', client: '거래처 A' }),
  make('next', { due: '2026-12-28' }),
  make('undated'),
  completeItem(make('done', { due: today }), { now }),
  removeItem(make('gone', { due: today }), { now }),
  completeItem(life('pill', { repeat: 'daily' }), { now }),
];

test('오늘 탭: 지남·오늘·내일·이번 주, 완료 수', () => {
  const v = todayView(items, today);
  assert.deepEqual(v.groups.map((g) => [g.name, g.items.map((t) => t.id)]),
    [['지남', ['late']], ['오늘', ['today', 'done']], ['내일', ['tomorrow', 'pill']]]);
  assert.deepEqual(v.counts, { late: 1, open: 1, done: 2 });
});

test('마감 묶음과 거래처 묶음', () => {
  const work = items.filter((t) => t.area === 'work' && !t.deleted);
  assert.deepEqual(dueBuckets(work, today).map((g) => g.name), ['지남', '오늘', '내일', '나중', '날짜 없음']);
  assert.deepEqual(groupByClient(items).map((g) => g.client), ['거래처 A', '거래처 B', '']);
});

test('캘린더: 반복 예정', () => {
  const list = [life('trash', { repeat: 'weekly', weekdays: [0, 3] })];
  assert.equal(onDay(list, today, today).real.length, 1);
  assert.equal(onDay(list, '2026-12-27', today).plan.length, 1);
  assert.equal(onDay(list, '2026-12-28', today).plan.length, 0);
});

test('합치기: 늦은 쪽 우선, 양쪽 항목 유지, 모르는 필드, 30일 지난 삭제 정리', () => {
  const doc = (...list) => ({ schema: 1, updatedAt: 1, items: list });
  const a = { id: 'a', title: '내 것', updatedAt: 20 };
  const theirs = { id: 'a', title: '저쪽', updatedAt: 10, extra: 1 };
  const old = { id: 'o', deleted: true, updatedAt: now - TOMBSTONE_MS - 1 };
  const { doc: merged, ahead } = mergeDocs(doc(a, { id: 'mine', updatedAt: 1 }), { ...doc(theirs, { id: 'c-1', updatedAt: 5 }, old), note: 'top' }, now);
  assert.deepEqual(merged.items.map((t) => t.id), ['a', 'c-1', 'mine']);
  assert.deepEqual([merged.items[0].title, merged.items[0].extra, merged.note], ['내 것', 1, 'top']);
  assert.deepEqual(ahead, ['a', 'mine']);
});
