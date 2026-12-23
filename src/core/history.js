// 메모 편집의 되돌리기·다시. 열려 있는 동안 메모리에만 둔다.
const JOIN_MS = 1000;
const copy = (s) => ({ title: s.title, lines: s.lines.map((l) => ({ ...l })) });

export function createUndo(initial, { limit = 100 } = {}) {
  let past = [];
  let future = [];
  let cur = copy(initial);
  let last = null; // {key, at} 이어 치기를 한 단계로 묶는다
  const reset = (state) => { past = []; future = []; cur = copy(state); last = null; };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return {
    reset,
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    record(state, { key = null, now = Date.now() } = {}) {
      if (same(copy(state), cur)) return;
      const joined = key !== null && last?.key === key && now - last.at < JOIN_MS && past.length;
      if (!joined) past.push(cur);
      if (past.length > limit) past.shift();
      future = [];
      cur = copy(state);
      last = { key, at: now };
    },
    undo() {
      if (!past.length) return null;
      future.push(cur);
      cur = past.pop();
      last = null;
      return copy(cur);
    },
    redo() {
      if (!future.length) return null;
      past.push(cur);
      cur = future.pop();
      last = null;
      return copy(cur);
    },
  };
}

const FIELDS = ['title', 'body', 'date', 'client'];
const differs = (a, b) => FIELDS.some((k) => (a[k] ?? '') !== (b[k] ?? ''));

// snapshots: [{at, memo|null}] 새것부터. 바로 더 옛것과 달라진 시점만, 지금 내용과 같은 것은 뺀다.
export function pickVersions(snapshots, current) {
  const found = snapshots.filter((s) => s.memo);
  return found
    .filter((s, i) => (!found[i + 1] || differs(s.memo, found[i + 1].memo)) && differs(s.memo, current))
    .map(({ at, memo }) => ({ at, title: memo.title ?? '', body: memo.body ?? '', date: memo.date ?? null, client: memo.client ?? '' }));
}

// 상태를 from에서 to로 바꾼 뒤 커서를 둘 곳. {line: 번호|'title', caret} 또는 null(달라진 것 없음)
function caretAfter(a, b) {
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < max - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return b.length - tail;
}
export function changeSpot(from, to) {
  if (from.title !== to.title) return { line: 'title', caret: caretAfter(from.title, to.title) };
  const [a, b] = [from.lines, to.lines];
  const i = Array.from({ length: Math.max(a.length, b.length) }, (_, k) => k)
    .find((k) => a[k]?.text !== b[k]?.text || a[k]?.type !== b[k]?.type || a[k]?.done !== b[k]?.done);
  if (i === undefined) return null;
  const end = (k) => ({ line: k, caret: b[k].text.length });
  if (a.length > b.length) { // 줄이 사라짐: 나눈 것을 되돌렸으면 나눈 자리로
    if (i > 0 && !a[i].text) return end(i - 1);
    if (b[i] && b[i].text === a[i].text + a[i + 1].text) return { line: i, caret: a[i].text.length };
    return end(Math.min(i, b.length - 1));
  }
  if (a.length < b.length) { // 줄이 생김: 합친 것을 되돌렸으면 아랫줄 처음으로
    if (a[i] && a[i].text === b[i].text + b[i + 1].text) return { line: i + 1, caret: 0 };
    return end(i);
  }
  return { line: i, caret: caretAfter(a[i].text, b[i].text) };
}
