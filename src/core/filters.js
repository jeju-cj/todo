// 화면용 조회. today는 'YYYY-MM-DD'(localDate()). 날짜는 문자열로 비교한다.
import { addDays, isValidDate, localDate, weekday } from './dates.js';
import { isRepeating, matches } from './recurrence.js';

export const alive = (items) => items.filter((t) => !t.deleted);
export const dueOf = (t) => (isValidDate(t.due) ? t.due : null);

export const isChecked = (t) => !!t.done;
export const doneToday = (t, today) => !!t.done && !!t.doneAt && localDate(new Date(t.doneAt)) === today;
export const isLate = (t, today) => !t.done && !!dueOf(t) && dueOf(t) < today;

export function compareItems(a, b) {
  return (dueOf(a) ?? '9999').localeCompare(dueOf(b) ?? '9999') || (a.createdAt ?? 0) - (b.createdAt ?? 0);
}

export const endOfWeek = (today) => addDays(today, (7 - weekday(today)) % 7); // 일요일까지

export const BUCKETS = ['지남', '오늘', '내일', '이번 주', '나중', '날짜 없음'];

function bucketOf(t, today) {
  const d = dueOf(t);
  if (!d) return 5;
  if (d < today) return 0;
  if (d === today) return 1;
  if (d === addDays(today, 1)) return 2;
  return d <= endOfWeek(today) ? 3 : 4;
}

// 미완료만 마감 묶음으로. 빈 묶음은 뺀다.
export function dueBuckets(list, today) {
  const groups = BUCKETS.map((name) => ({ name, items: [] }));
  for (const t of [...list].sort(compareItems)) if (!t.done) groups[bucketOf(t, today)].items.push(t);
  return groups.filter((g) => g.items.length);
}

// 오늘 탭: 지남·오늘·내일·이번 주. 오늘 완료한 것은 '오늘'에 남긴다.
// counts.open 은 지남을 뺀 오늘 남은 일, counts.done 은 반복 완료(lastDone)도 센다.
export function todayView(items, today) {
  const list = alive(items).sort(compareItems);
  const buckets = BUCKETS.slice(0, 4).map((name) => ({ name, items: [] }));
  for (const t of list) {
    if (doneToday(t, today)) buckets[1].items.push(t);
    else if (!t.done && bucketOf(t, today) < 4) buckets[bucketOf(t, today)].items.push(t);
  }
  buckets[1].items.sort((a, b) => a.done - b.done);
  const counts = {
    late: buckets[0].items.length,
    open: buckets[1].items.filter((t) => !t.done).length,
    done: list.filter((t) => doneToday(t, today) || (isRepeating(t) && t.lastDone === today)).length,
  };
  return { groups: buckets.filter((g) => g.items.length), counts };
}

export const openFirst = (list) => [...list].sort((a, b) => !!a.done - !!b.done || compareItems(a, b));

export function clientNames(items) {
  return [...new Set(alive(items).filter((t) => t.area === 'work' && t.client).map((t) => String(t.client)))]
    .sort((a, b) => a.localeCompare(b, 'ko'));
}

export function groupByClient(items) {
  const work = alive(items).filter((t) => t.area === 'work');
  return [...clientNames(work), ''].map((client) => ({
    client, items: openFirst(work.filter((t) => String(t.client || '') === client)),
  })).filter((g) => g.items.length);
}

// 캘린더 하루: real = 그날이 마감인 항목(오늘이면 오늘 완료 포함), plan = 반복 예정
export function onDay(items, date, today) {
  const list = alive(items).sort(compareItems);
  const real = list.filter((t) => dueOf(t) === date || (date === today && doneToday(t, today)));
  const plan = list.filter((t) => isRepeating(t) && dueOf(t) && date > dueOf(t) && date > today && matches(t, date));
  return { real, plan };
}
