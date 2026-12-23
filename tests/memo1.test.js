import test from 'node:test';
import assert from 'node:assert/strict';
import { conflictCopy, parseBody, photoIds, previewOf, searchMemos, serializeBody, shareBody, titleOf } from '../src/core/memos.js';

const body = '![사진](att:a1)\n- [ ] 견적 보내기 [→할 일](task:t1)\n- [x] 끝\n## 소제목\n<img src=x onerror=1>\n![x](att:../y)';

test('사진 줄과 보낸 표시는 왕복해도 그대로', () => {
  assert.equal(serializeBody(parseBody(body)), body);
  assert.deepEqual(photoIds({ body }), ['a1']);
  assert.equal(parseBody(body)[1].text, '견적 보내기');
  assert.equal(parseBody('![x](att:../y)')[0].type, 'text');
});

test('제목·미리보기·검색·공유에서는 표시를 뺀다', () => {
  const memo = { title: '', body };
  assert.equal(titleOf(memo), '견적 보내기');
  assert.equal(previewOf(memo), '끝');
  assert.equal(searchMemos([memo], 'task:t1').length, 0);
  assert.equal(searchMemos([memo], 'att:a1').length, 0);
  assert.ok(shareBody(body).startsWith('(사진)\n- [ ] 견적 보내기\n'));
});

test('여러 단어는 모두 맞아야 한다', () => {
  const memo = { title: '상담', body: '견적 요청', client: '거래처 C' };
  assert.equal(searchMemos([memo], '견적 거래처').length, 1);
  assert.equal(searchMemos([memo], '견적 발주').length, 0);
});

test('충돌 사본은 고정하지 않는다', () => {
  assert.equal(conflictCopy({ id: 'm1', title: 'a', body: '', pinnedAt: 5, updatedAt: 1 }).pinnedAt, null);
});
