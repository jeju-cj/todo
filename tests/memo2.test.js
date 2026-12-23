import test from 'node:test';
import assert from 'node:assert/strict';
import {
  byPinned, insertPhotos, isBlankBody, isEmptyMemo, markRanges, markSent, mergeMemos, parseBody, pinnedFirst, pinPreview,
  purgeMemos, searchPreview, serializeBody, templateLines, templateTitle,
} from '../src/core/memos.js';
import { clientCounts, renameClient } from '../src/core/items.js';

const put = (body, at) => {
  const out = insertPhotos(parseBody(body), at, ['p1', 'p2']);
  return { body: serializeBody(out.lines).replaceAll('![사진](att:p1)', '1').replaceAll('![사진](att:p2)', '2'), focus: out.focus };
};

test('사진 넣는 위치 4가지와 커서를 둔 적 없음', () => {
  assert.deepEqual(put('가\n\n나', { line: 1, caret: 0 }), { body: '가\n1\n2\n\n나', focus: 3 });
  assert.deepEqual(put('가나', { line: 0, caret: 0 }), { body: '1\n2\n\n가나', focus: 2 });
  assert.deepEqual(put('가나', { line: 0, caret: 1 }), { body: '가\n1\n2\n\n나', focus: 3 });
  assert.deepEqual(put('- [ ] 할 것\n끝', { line: 0, caret: 0 }), { body: '- [ ] 할 것\n1\n2\n\n끝', focus: 3 });
  assert.deepEqual(put('## 제목', { line: 0, caret: 1 }), { body: '## 제목\n1\n2\n', focus: 3 });
  assert.deepEqual(put('가', null), { body: '가\n1\n2\n', focus: 3 });
  assert.deepEqual(put('', null), { body: '1\n2\n', focus: 2 });
  assert.deepEqual(put('가', { line: 9, caret: 9 }), { body: '가\n1\n2\n', focus: 3 });
});

test('사진만 있는 메모는 빈 메모가 아니다', () => {
  assert.equal(isEmptyMemo({ title: '', body: '![사진](att:p1)', attachments: [] }), false);
});

test('템플릿 본문과 제목', () => {
  assert.equal(serializeBody(templateLines('consult')),
    '## 만난 사람\n\n## 용건\n\n## 요청·불만\n\n## 우리가 말한 것\n\n## 다음 할 일\n- [ ] \n## 다음 연락일\n');
  assert.ok(serializeBody(templateLines('meeting')).endsWith('## 할 일 (담당·기한)\n- [ ] '));
  assert.equal(templateTitle('consult', '거래처 C', '2026-12-23'), '거래처 C 상담');
  assert.equal(templateTitle('consult', '', '2026-12-23'), '상담');
  assert.equal(templateTitle('meeting', '', '2026-12-23'), '회의록 12/23');
  assert.equal(templateTitle('idea', '', '2026-12-23'), '아이디어');
  assert.equal(isBlankBody(parseBody('')), true);
  assert.equal(isBlankBody(parseBody('- [ ] ')), false);
});

test('보낸 표시는 기억한 줄 우선, 표시 없는 같은 줄, 없으면 생략', () => {
  const lines = parseBody('- [ ] 전화\n- [ ] 전화');
  assert.equal(serializeBody(markSent(lines, { line: 1, text: '전화' }, 't1')), '- [ ] 전화\n- [ ] 전화 [→할 일](task:t1)');
  assert.equal(serializeBody(markSent(parseBody('새 줄\n- [ ] 전화'), { line: 0, text: '전화' }, 't1')), '새 줄\n- [ ] 전화 [→할 일](task:t1)');
  const sent = parseBody('- [ ] 전화 [→할 일](task:t1)');
  assert.equal(serializeBody(markSent(sent, { line: 0, text: '전화', prev: 't1' }, 't2')), '- [ ] 전화 [→할 일](task:t2)');
  assert.equal(markSent(sent, { line: 0, text: '전화' }, 't2'), null);
});

test('고정은 고정한 순, 미리보기는 소제목을 빼고 줄을 유지', () => {
  const memos = [{ id: 'a', date: '2026-12-01' }, { id: 'b', date: '2026-12-02', pinnedAt: 1 }, { id: 'c', date: '2026-11-01', pinnedAt: 2 }];
  assert.deepEqual(byPinned(memos).map((m) => m.id), ['c', 'b']);
  assert.deepEqual(pinnedFirst(memos).map((m) => m.id), ['c', 'b', 'a']);
  assert.equal(pinPreview({ title: '기본', body: '## 담당\n첫째\n둘째' }), '첫째\n둘째');
  assert.equal(pinPreview({ title: '', body: '첫째\n둘째' }), '둘째');
});

test('강조 구간은 겹치면 합치고, 미리보기는 맞은 줄', () => {
  assert.deepEqual(markRanges('가나다라', ['가나', '나다']), [{ text: '가나다', hit: true }, { text: '라', hit: false }]);
  assert.equal(searchPreview({ title: '상담', body: '첫 줄\n행사 진열' }, ['진열']), '행사 진열');
});

test('거래처 이름 바꾸기는 trim해 정확히 같은 것만, 삭제한 것은 제외', () => {
  const list = [{ id: 1, client: ' 거래처C ', done: true, updatedAt: 5 }, { id: 2, client: '거래처C점' }, { id: 3, client: '거래처C', deleted: true }];
  const out = renameClient(list, '거래처C', '거래처 C', { now: 1 });
  assert.deepEqual(out.map((r) => [r.id, r.client, r.updatedAt]), [[1, '거래처 C', 6]]);
  assert.deepEqual(clientCounts(list, [{ client: '거래처C' }]).map((c) => [c.name, c.tasks, c.memos]), [['거래처C', 1, 1], ['거래처C점', 1, 0]]);
});

test('원본을 지워 30일이 지나도 사본이 보여 주는 사진의 첨부 정보는 남는다', () => {
  const now = 100 * 86400000;
  const original = { id: 'm1', deleted: true, updatedAt: 1, attachments: [{ id: 'a1' }] };
  const copy = { id: 'm2', body: '![사진](att:a1)', updatedAt: now };
  const other = { id: 'm3', deleted: true, updatedAt: 1, attachments: [{ id: 'a9' }] };
  assert.deepEqual(purgeMemos([original, copy, other], now).map((m) => m.id), ['m1', 'm2']);
  assert.deepEqual(mergeMemos({ memos: [original, copy] }, { memos: [] }, { now }).doc.memos.map((m) => m.id), ['m1', 'm2']);
});
