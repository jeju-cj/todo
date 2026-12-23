// 하루 일정 출력(A4 세로, 흑백). design/PRINT.md
import { isLate, dueOf, onDay, openFirst, todayView } from '../core/filters.js';
import { eventsOn, eventTime, eventTitle, STALE_MS } from '../core/gcal.js';
import { holidayName } from '../core/holidays.js';
import { memosOn, titleOf } from '../core/memos.js';
import { quoteFor } from '../core/quotes.js';
import { daysInMonth, localDate, makeDate, parts, weekday } from '../core/dates.js';
import { h, replace } from './dom.js';
import { dayName, DAYS, monthDay, repeatText } from './format.js';

// 그 날짜가 속한 달. 흑백·배경 인쇄 끔에서도 보이게 선과 밑줄만 쓴다(고른 날: 테두리, 일요일·공휴일: 밑줄).
function miniCalendar(date) {
  const { y, m } = parts(date);
  const cells = [...DAYS].map((name, i) => h(`em${i ? '' : '.hol'}`, {}, name));
  for (let i = weekday(makeDate(y, m, 1)); i > 0; i--) cells.push(h('span'));
  for (let n = 1; n <= daysInMonth(y, m); n++) {
    const day = makeDate(y, m, n);
    const holiday = weekday(day) === 0 || !!holidayName(day);
    cells.push(h(`span${holiday ? '.hol' : ''}${day === date ? '.on' : ''}`, {}, String(n)));
  }
  return h('div.pr-cal', { 'aria-label': `${y}년 ${m}월 달력` }, h('p', {}, `${m}월`), h('div', {}, cells));
}

// data: {date, today, items, memos, events, updatedAt, quoteOn}
export function printSheet({ date, today, items, memos, events, updatedAt, quoteOn }) {
  const { y, m, d } = parts(date);
  const isToday = date === today;
  let late = [];
  let todo;
  if (isToday) {
    const { groups } = todayView(items, today);
    late = (groups.find((g) => g.name === '지남')?.items ?? []).filter((t) => !t.done);
    todo = (groups.find((g) => g.name === '오늘')?.items ?? []).map((t) => ({ t }));
  } else {
    const { real, plan } = onDay(items, date, today);
    todo = [...openFirst(real).map((t) => ({ t })), ...plan.map((t) => ({ t, plan: true }))];
  }
  todo = todo.filter(({ t }) => !t.done);
  const list = eventsOn(events, date);
  const notes = memosOn(memos, date);

  const task = (t, plan) => {
    const sub = [t.area !== 'life' && t.client, repeatText(t), !plan && isLate(t, today) && dueOf(t) && `마감 ${monthDay(dueOf(t))}`].filter(Boolean).join(', ');
    return h('div.pr-item', {}, h('i'), h('div', {}, h('b', {}, String(t.title ?? '')), sub && h('small', {}, sub)));
  };
  const block = (title, rows, cls = '') => rows.length > 0 && h(`section${cls}`, {}, h('h2', {}, title), rows);
  const work = todo.filter(({ t }) => t.area !== 'life');
  const life = todo.filter(({ t }) => t.area === 'life');
  const total = late.length + todo.length;
  const holiday = holidayName(date);
  const old = updatedAt && Date.now() - updatedAt > STALE_MS ? ` (${monthDay(localDate(new Date(updatedAt)))} 기준)` : '';
  const quote = quoteOn && quoteFor(date);

  return h('div.pr', {},
    h('header', {}, h('span.pr-num', {}, String(d)),
      h('div', {}, h('h1', {}, `${dayName(date)}요일${holiday ? `, ${holiday}` : ''}`), h('p', {}, `${y}년 ${m}월 ${d}일`)),
      miniCalendar(date)),
    !total && !list.length && !notes.length && h('p.pr-none', {}, isToday ? '오늘 할 일이 없습니다' : '이날 할 일이 없습니다'),
    h('div.pr-cols', {},
      h('div', {},
        block('지난 마감', late.map((t) => task(t)), '.pr-late'),
        block('업무', work.map(({ t, plan }) => task(t, plan))),
        block('생활', life.map(({ t, plan }) => task(t, plan)))),
      h('div', {},
        block(`일정${old}`, list.map((e) => h('div.pr-ev', {}, h('time', {}, eventTime(e)), h('div', {}, h('b', {}, eventTitle(e)), h('small', {}, String(e.calendar ?? '')))))),
        block('메모', notes.map((x) => h('div.pr-memo', {}, h('b', {}, titleOf(x)), x.client && h('small', {}, x.client)))))),
    h('div.pr-write', {}, h('h2', {}, '적을 곳'), h('div.pr-lines', {}, Array.from({ length: 30 }, () => h('i')))),
    // 앱 화면(.quote)과 같은 모양: 가운데, 문구 굵게, 말한 사람은 다음 줄 오른쪽 끝
    quote && h('footer', {}, h('div', {}, quote.text, quote.source && h('small', {}, quote.source))));
}

export function fillPrint(data) {
  const root = document.getElementById('print');
  replace(root, data && printSheet(data));
  document.body.classList.toggle('has-sheet', !!data);
}

export function printNow() {
  // 안드로이드 앱(WebView)은 window.print()가 없어 네이티브 인쇄를 부른다.
  if (/TodoApp\//.test(navigator.userAgent)) location.href = 'todofile://print';
  else window.print();
}
