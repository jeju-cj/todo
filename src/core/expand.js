// 오늘 화면 달력 펼치기·접기의 계산. design/EXPAND.md
import { addDays, daysInMonth, makeDate, parts, weekday } from './dates.js';

export const ROW = 44;        // 한 주의 높이
const AXIS_PX = 8;            // 이만큼 움직이면 가로·세로를 정한다
const FLICK = 0.4;            // px/ms
const SNAP = 0.35;            // 이만큼 넘게 끌면 전환

// 그 날짜가 속한 달의 주(일~토)들. index: 그 날짜가 있는 주
export function monthGrid(date) {
  const { y, m } = parts(date);
  const first = makeDate(y, m, 1);
  const lead = weekday(first);
  const weeks = Math.ceil((lead + daysInMonth(y, m)) / 7);
  const start = addDays(first, -lead);
  const dates = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  return { dates, weeks, index: Math.floor(dates.indexOf(date) / 7) };
}

export function axisOf(dx, dy) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_PX) return null;
  return Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
}

// 0 = 접힘, 1 = 펼침
export function dragProgress(start, dy, weeks) {
  const span = ROW * (weeks - 1);
  return Math.min(1, Math.max(0, (start * span + dy) / span));
}

// 놓았을 때 펼칠지. velocity: 아래로 +
export function releaseOpen(wasOpen, progress, velocity) {
  if (Math.abs(velocity) >= FLICK) return velocity > 0;
  const moved = wasOpen ? 1 - progress : progress;
  return moved > SNAP ? !wasOpen : wasOpen;
}

// 펼친 상태의 달 이동: 그 달에 오늘이 있으면 오늘, 아니면 1일
export function monthStep(date, k, today) {
  const { y, m } = parts(date);
  const total = y * 12 + m - 1 + k;
  const first = makeDate(Math.floor(total / 12), (total % 12) + 1, 1);
  return today.slice(0, 7) === first.slice(0, 7) ? today : first;
}

// 키보드로 옮길 날짜. 처리하지 않는 키는 null
export function keyTarget(date, key, open, today) {
  if (key === 'ArrowLeft') return addDays(date, -1);
  if (key === 'ArrowRight') return addDays(date, 1);
  if (!open) return null;
  if (key === 'ArrowUp') return addDays(date, -7);
  if (key === 'ArrowDown') return addDays(date, 7);
  if (key === 'PageUp') return monthStep(date, -1, today);
  if (key === 'PageDown') return monthStep(date, 1, today);
  return null;
}
