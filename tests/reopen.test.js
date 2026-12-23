import test from 'node:test';
import assert from 'node:assert/strict';
import { AWAY_MS, shouldReopen } from '../src/core/reopen.js';

const at = 1_000_000;
const away = { at, day: '2026-12-23' };
const back = (ms, more = {}) => ({ now: at + ms, today: '2026-12-23', busy: false, ...more });

test('5분 이상 또는 날짜가 바뀌면 첫 화면', () => {
  assert.equal(shouldReopen(away, back(AWAY_MS)), true);
  assert.equal(shouldReopen(away, back(AWAY_MS - 1)), false);
  assert.equal(shouldReopen(away, back(1000, { today: '2026-12-24' })), true);
  assert.equal(shouldReopen(null, back(AWAY_MS)), false);
});

test('편집 중이거나 파일 선택·카메라에서 돌아오면 그대로', () => {
  assert.equal(shouldReopen(away, back(AWAY_MS, { busy: true })), false);
  assert.equal(shouldReopen(away, back(AWAY_MS, { pickedAt: at - 300 })), false);
  assert.equal(shouldReopen(away, back(AWAY_MS, { pickedAt: at - 60000 })), true);
});
