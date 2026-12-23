// repeat: 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly'
// 확장 필드: weekdays [0(일)~6(토)] (weekly), monthDay 1~31 (monthly, 원래 날짜)
import { addDays, daysInMonth, isValidDate, parts, weekday } from './dates.js';

export const REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
export const isRepeating = (item) => REPEATS.indexOf(item.repeat) > 0;

export function weekdayList(item) {
  const list = Array.isArray(item.weekdays)
    ? item.weekdays.filter((w) => Number.isInteger(w) && w >= 0 && w <= 6) : [];
  return [...new Set(list)].sort((a, b) => a - b);
}

// monthDay가 현재 마감일과 맞지 않으면(다른 곳에서 마감일만 옮긴 경우) 마감일의 날짜를 쓴다.
export function anchorDay(item) {
  const due = isValidDate(item.due) ? parts(item.due) : null;
  const day = item.monthDay;
  const ok = Number.isInteger(day) && day >= 1 && day <= 31;
  if (!due) return ok ? day : null;
  return ok && due.d === Math.min(day, daysInMonth(due.y, due.m)) ? day : due.d;
}

// date가 반복 규칙에 해당하는 날인지
export function matches(item, date) {
  switch (item.repeat) {
    case 'daily': return true;
    case 'weekdays': return weekday(date) >= 1 && weekday(date) <= 5;
    case 'weekly': {
      const list = weekdayList(item);
      if (list.length) return list.includes(weekday(date));
      return isValidDate(item.due) && weekday(date) === weekday(item.due);
    }
    case 'monthly': {
      const { y, m, d } = parts(date);
      return d === Math.min(anchorDay(item) ?? d, daysInMonth(y, m));
    }
    default: return false;
  }
}

// from 당일 또는 그 이후의 첫 해당일
export function firstOccurrence(item, from) {
  for (let i = 0; i <= 62; i++) {
    const date = addDays(from, i);
    if (matches(item, date)) return date;
  }
  return from;
}

// 완료 뒤 마감일: 이번 마감일과 오늘 모두보다 뒤. 밀린 차례는 건너뛴다.
export function nextDue(item, today) {
  const due = isValidDate(item.due) ? item.due : today;
  const base = due > today ? due : today;
  const rule = { ...item, due };
  if (rule.repeat === 'weekly' && !weekdayList(rule).length) rule.weekdays = [weekday(due)];
  if (rule.repeat === 'monthly') rule.monthDay = anchorDay(rule);
  return firstOccurrence(rule, addDays(base, 1));
}
