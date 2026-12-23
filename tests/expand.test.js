import test from 'node:test';
import assert from 'node:assert/strict';
import { axisOf, dragProgress, keyTarget, monthGrid, monthStep, releaseOpen } from '../src/core/expand.js';

test('달력 주 수: 4·5·6주', () => {
  const feb = monthGrid('2026-02-01'); // 1일이 일요일인 28일
  assert.deepEqual([feb.weeks, feb.dates[0], feb.dates.at(-1), feb.index], [4, '2026-02-01', '2026-02-28', 0]);
  const dec = monthGrid('2026-12-31');
  assert.deepEqual([dec.weeks, dec.dates[0], dec.dates.at(-1), dec.index], [5, '2026-11-29', '2027-01-02', 4]);
  const may = monthGrid('2027-05-15');
  assert.deepEqual([may.weeks, may.dates[0], may.dates.at(-1)], [6, '2027-04-25', '2027-06-05']);
});

test('제스처: 축, 진행, 놓기', () => {
  assert.equal(axisOf(3, 7), null);
  assert.equal(axisOf(3, 9), 'y');
  assert.equal(axisOf(-9, 8), 'x');
  assert.equal(dragProgress(0, 88, 5), 0.5);
  assert.equal(dragProgress(0, -50, 5), 0);
  assert.equal(dragProgress(1, 50, 5), 1);
  assert.equal(releaseOpen(false, 0.3, 0), false);
  assert.equal(releaseOpen(false, 0.4, 0), true);
  assert.equal(releaseOpen(true, 0.7, 0), true);
  assert.equal(releaseOpen(true, 0.6, 0), false);
  assert.equal(releaseOpen(false, 0.1, 0.5), true);
  assert.equal(releaseOpen(true, 0.9, -0.4), false);
});

test('달 이동과 키보드', () => {
  assert.equal(monthStep('2026-12-05', 1, '2026-12-23'), '2027-01-01');
  assert.equal(monthStep('2027-01-20', -1, '2026-12-23'), '2026-12-23');
  assert.equal(keyTarget('2026-12-31', 'ArrowRight', false, '2026-12-23'), '2027-01-01');
  assert.equal(keyTarget('2026-12-23', 'ArrowDown', false, '2026-12-23'), null);
  assert.equal(keyTarget('2026-12-23', 'ArrowDown', true, '2026-12-23'), '2026-12-30');
  assert.equal(keyTarget('2026-12-23', 'PageUp', true, '2026-12-23'), '2026-11-01');
  assert.equal(keyTarget('2026-12-23', 'a', true, '2026-12-23'), null);
});

test("첫 화면에 저장된 '캘린더'는 '오늘'로 열린다", async () => {
  const { createStore, START_VIEWS } = await import('../src/storage/store.js');
  const map = new Map();
  const store = createStore({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) });
  store.setShared({ startView: '캘린더' });
  assert.equal(store.startView(), '오늘');
  assert.deepEqual(START_VIEWS, ['오늘', '업무', '생활', '메모']);
});

test('달력 주 수·제스처 경계', () => {
  const leap = monthGrid('2028-02-29');
  assert.deepEqual([leap.weeks, leap.dates.length, leap.index], [5, 35, 4]);
  assert.equal(axisOf(0, -8), 'y');
  assert.equal(axisOf(8, 8), 'x');
  assert.equal(dragProgress(0, 66, 4), 0.5);
  assert.equal(dragProgress(1, -110, 6), 0.5);
  assert.equal(releaseOpen(true, 0.9, 0.4), true);
  assert.equal(releaseOpen(false, 0.9, -0.4), false);
  assert.equal(releaseOpen(false, 0.35, 0), false);
});

test('펼친 달력의 공휴일 이름과 자료 없는 해', async () => {
  const { hasHolidayData, holidayShort } = await import('../src/core/holidays.js');
  assert.equal(holidayShort('2027-02-09'), '대체휴일');
  assert.equal(holidayShort('2027-05-13'), '석가탄신');
  assert.equal(holidayShort('2026-12-23'), '');
  assert.equal(hasHolidayData(2027), true);
  assert.equal(hasHolidayData(2028), false);
});
