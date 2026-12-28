import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickEnglish } from '../src/ui/panels.js';

test('오늘의 영어: 오늘 항목, 없으면 가장 최근', () => {
  const doc = { schema: 1, days: [
    { date: '2026-12-27', phrase: 'Old one' },
    { date: '2026-12-28', phrase: 'Touch base', updatedAt: 1 },
    { date: '2026-12-28', phrase: 'Touch base (fixed)', updatedAt: 2 },
    { date: '2026-12-29', phrase: 'Tomorrow' },
    { date: '2026-12-26', phrase: '' },
  ] };
  assert.equal(pickEnglish(doc, '2026-12-28').entry.phrase, 'Touch base (fixed)');
  assert.equal(pickEnglish({ days: doc.days.filter((x) => x.date !== '2026-12-28') }, '2026-12-28').entry.phrase, 'Old one');
  assert.equal(pickEnglish(null, '2026-12-28'), null);
  assert.equal(pickEnglish({ days: [{ date: '2026-12-30', phrase: 'Later' }] }, '2026-12-28'), null);
});
