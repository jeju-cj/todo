import { addDays, localDate, parts, weekday } from '../core/dates.js';
import { dueOf } from '../core/filters.js';
import { anchorDay, weekdayList } from '../core/recurrence.js';

export const DAYS = '일월화수목금토';
export const dayName = (d) => DAYS[weekday(d)];
export const monthDay = (d) => `${parts(d).m}월 ${parts(d).d}일`;
export const longDate = (d) => `${monthDay(d)} (${dayName(d)})`;
export const clock = (ms) => new Date(ms).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });

// 보조 줄의 마감 표기. 지난 마감은 호출하는 쪽에서 빨간색으로 그린다.
export function dueLabel(item, today) {
  const d = dueOf(item);
  if (!d) return '';
  if (d < today && !item.done) return `${monthDay(d)} 마감`;
  if (d === today) return '오늘';
  return d === addDays(today, 1) ? '내일' : longDate(d);
}

export function repeatText(item) {
  switch (item.repeat) {
    case 'daily': return '매일';
    case 'weekdays': return '평일';
    case 'weekly': {
      const list = weekdayList(item).length ? weekdayList(item) : dueOf(item) ? [weekday(item.due)] : [];
      const ordered = [...list].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // 월~일 순
      return list.length ? `매주 ${ordered.map((w) => DAYS[w]).join(', ')}` : '매주';
    }
    case 'monthly': return anchorDay(item) ? `매월 ${anchorDay(item)}일` : '매월';
    default: return '';
  }
}

export const shortDate = (d, today) => (d === today ? '오늘' : `${parts(d).m}/${parts(d).d}`);
export const stampText = (ms, today) => {
  const d = localDate(new Date(ms));
  return `${d === today ? '오늘' : monthDay(d)} ${clock(ms)}`;
};

// 마감까지 남은 날: D-3, D-day, 지나면 D+2. 마감이 없거나 끝낸 할 일은 ''.
export function dday(item, today) {
  const d = dueOf(item);
  if (!d || item.done) return { text: '', n: null };
  const n = Math.round((Date.UTC(...ymd(d)) - Date.UTC(...ymd(today))) / 864e5);
  return { text: n === 0 ? 'D-day' : n > 0 ? `D-${n}` : `D+${-n}`, n };
}
const ymd = (s) => { const { y, m, d } = parts(s); return [y, m - 1, d]; };
