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
