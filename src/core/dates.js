// 날짜는 'YYYY-MM-DD' 문자열(달력 날짜)로만 다룬다. 계산은 UTC로 해서 시간대 영향을 없앤다.
const RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;

export function daysInMonth(year, month) { // month: 1~12
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidDate(s) {
  const m = typeof s === 'string' && RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  return y >= 1970 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
}

const pad = (n) => String(n).padStart(2, '0');
export const makeDate = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

export function parts(s) {
  if (!isValidDate(s)) throw new RangeError(`잘못된 날짜: ${s}`);
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

export function addDays(s, n) {
  const { y, m, d } = parts(s);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}

export function weekday(s) { // 0=일 ... 6=토
  const { y, m, d } = parts(s);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// 기기 현지 시간 기준의 날짜. toISOString()은 UTC라 한국에서 오전 9시 전이면 어제가 된다.
export function localDate(date = new Date()) {
  return makeDate(date.getFullYear(), date.getMonth() + 1, date.getDate());
}
