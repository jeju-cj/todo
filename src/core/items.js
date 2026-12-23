// todos.json의 항목. 모르는 필드는 항상 그대로 둔다(전개 연산으로만 고친다).
// createdAt·updatedAt·doneAt 은 ms, due·lastDone 은 'YYYY-MM-DD'.
import { isValidDate, localDate, parts, weekday } from './dates.js';
import { anchorDay, firstOccurrence, isRepeating, nextDue, REPEATS, weekdayList } from './recurrence.js';

export const KNOWN_FIELDS = ['id', 'title', 'area', 'client', 'due', 'repeat', 'done', 'doneAt', 'lastDone',
  'note', 'createdAt', 'updatedAt', 'deleted', 'source', 'weekdays', 'monthDay', 'attachments', 'memoId'];
const SCHEDULE = ['due', 'repeat', 'weekdays', 'monthDay'];

export const newId = (now = Date.now()) => `t${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
// 다른 기기의 시계가 앞서 있어도 내 수정이 지지 않도록 항상 이전 값보다 크게 한다.
export const stampAfter = (item, now) => Math.max(now, (Number(item.updatedAt) || 0) + 1);
const trim = (v) => (typeof v === 'string' ? v.trim() : '');

function check(item) {
  if (!trim(item.title)) throw new RangeError('할 일을 입력하세요');
  if (item.area !== 'work' && item.area !== 'life') throw new RangeError("area는 'work' 또는 'life'");
}

// 반복 규칙과 마감일을 맞춘다. 사용자가 일정을 정하거나 바꿀 때만 부른다.
function schedule(item, today) {
  const out = { ...item };
  if (!REPEATS.includes(out.repeat)) out.repeat = 'none';
  if (out.due && !isValidDate(out.due)) throw new RangeError('날짜가 올바르지 않습니다');
  out.due = out.due || null;
  if (out.repeat !== 'weekly') delete out.weekdays;
  if (out.repeat !== 'monthly') delete out.monthDay;
  if (!isRepeating(out)) return out;
  const from = out.due ?? today;
  if (out.repeat === 'weekly') {
    const list = weekdayList(out);
    out.weekdays = list.length ? list : [weekday(from)];
  }
  if (out.repeat === 'monthly') {
    out.monthDay ??= parts(from).d;
    // 규칙 날짜를 기준으로 맞춘다(마감일의 날짜로 덮지 않도록 due 없이 찾는다).
    out.due = firstOccurrence({ ...out, due: null }, from);
    return out;
  }
  out.due = firstOccurrence(out, from);
  return out;
}

export function createItem(input, { now = Date.now(), id = newId(now) } = {}) {
  const item = schedule({
    ...input, id,
    title: trim(input.title),
    area: input.area,
    client: input.area === 'work' ? trim(input.client) : '',
    due: input.due || null,
    repeat: input.repeat || 'none',
    done: false, doneAt: null, lastDone: null,
    note: trim(input.note),
    createdAt: now, updatedAt: now, deleted: false, source: 'app',
  }, localDate(new Date(now)));
  check(item);
  return item;
}

export function editItem(item, patch, { now = Date.now() } = {}) {
  let next = { ...item, ...patch, id: item.id, updatedAt: stampAfter(item, now) };
  if ('title' in patch) next.title = trim(patch.title);
  if ('note' in patch) next.note = trim(patch.note);
  if ('client' in patch) next.client = trim(patch.client);
  if (next.area === 'life') next.client = '';
  const changed = SCHEDULE.some((k) => k in patch && JSON.stringify(patch[k] ?? null) !== JSON.stringify(item[k] ?? null));
  // 마감일이나 반복을 새로 정하면 매월의 기준 날짜는 마감일을 따른다.
  if (changed && !('monthDay' in patch)) delete next.monthDay;
  if (changed) next = schedule(next, localDate(new Date(now)));
  check(next);
  return next;
}

// 반복 항목은 done=false를 유지하고 마감일만 다음 차례로 옮긴다.
export function completeItem(item, { now = Date.now() } = {}) {
  const today = localDate(new Date(now));
  if (!isRepeating(item)) return { ...item, done: true, doneAt: now, updatedAt: stampAfter(item, now) };
  const next = { ...item, done: false, doneAt: now, lastDone: today, due: nextDue(item, today), updatedAt: stampAfter(item, now) };
  if (item.repeat === 'monthly') next.monthDay = anchorDay({ ...item, due: item.due ?? today });
  return next;
}

// 완료한 항목의 체크를 다시 눌렀을 때. 반복 항목은 done이 되지 않으므로 토스트의 되돌리기를 쓴다.
export const reopenItem = (item, { now = Date.now() } = {}) =>
  ({ ...item, done: false, doneAt: null, updatedAt: stampAfter(item, now) });

// 거래처 이름 바꾸기·합치기(할 일·메모 공통). 바뀐 레코드만 돌려준다.
const clientOf = (r) => String(r.client ?? '').trim();
export const renameClient = (records, from, to, { now = Date.now() } = {}) => records
  .filter((r) => !r.deleted && clientOf(r) === from)
  .map((r) => ({ ...r, client: to, updatedAt: stampAfter(r, now) }));
export function clientCounts(items, memos) {
  const out = new Map();
  for (const [key, list] of [['tasks', items], ['memos', memos]]) {
    for (const r of list) {
      const name = !r.deleted && clientOf(r);
      if (!name) continue;
      if (!out.has(name)) out.set(name, { name, tasks: 0, memos: 0 });
      out.get(name)[key]++;
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

export const removeItem = (item, { now = Date.now() } = {}) =>
  ({ ...item, deleted: true, updatedAt: stampAfter(item, now) });
