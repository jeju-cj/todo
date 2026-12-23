import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { QUOTES } from '../src/core/quotes.js';

test('quotes.txt(위젯이 받는 목록)는 앱의 문구와 순서까지 같다', () => {
  const lines = readFileSync(new URL('../quotes.txt', import.meta.url), 'utf8').split('\n').filter(Boolean);
  assert.deepEqual(lines, QUOTES.map((q) => q.text), 'node widget/make-quotes.js 를 실행하세요');
});
