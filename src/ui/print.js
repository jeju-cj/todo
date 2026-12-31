// 하루 일정 출력(A4 세로, 흑백). design/PRINT.md
import { isLate, dueOf, onDay, openFirst, todayView } from '../core/filters.js';
import { eventsOn, eventTime, eventTitle, STALE_MS } from '../core/gcal.js';
import { holidayName } from '../core/holidays.js';
import { kindOf, memosOn, parseBody, TEMPLATES, titleOf } from '../core/memos.js';
import { quoteFor } from '../core/quotes.js';
import { addDays, daysInMonth, localDate, makeDate, parts, weekday } from '../core/dates.js';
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

// 다음 6일의 할 일·일정·메모(매일·평일 반복은 빼고). 날짜마다 한 줄 제목
function upcoming(date, today, items, memos, events) {
  const out = [];
  for (let k = 1; k <= 6; k++) {
    const day = addDays(date, k);
    const { real, plan } = onDay(items, day, today);
    const rows = [
      ...eventsOn(events, day).map((e) => [eventTime(e), eventTitle(e), '']),
      ...real.filter((t) => !t.done && dueOf(t) === day).map((t) => ['할 일', String(t.title ?? ''), t.area === 'life' ? '생활' : '', t.area === 'life' ? '' : t.client || '']),
      ...plan.filter((t) => t.repeat !== 'daily' && t.repeat !== 'weekdays').map((t) => ['반복', String(t.title ?? ''), '', t.area === 'life' ? '' : t.client || '']),
      ...memosOn(memos, day).map((x) => ['메모', titleOf(x), '', x.client || '']),
    ];
    if (!rows.length) continue;
    const holiday = holidayName(day);
    out.push(h('p.pr-day', {}, `${monthDay(day)} (${dayName(day)})${holiday ? ` ${holiday}` : ''}`),
      rows.map(([tag, text, sub, client]) => h('div.pr-wk', {}, h('em', {}, tag), h('span', {}, text, sub && h('small', {}, sub)), client && h('span.pr-cl', {}, client))));
  }
  return out;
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
    const client = t.area === 'life' ? '' : t.client;
    const sub = [t.area === 'life' && '생활', repeatText(t), !plan && isLate(t, today) && dueOf(t) && `마감 ${monthDay(dueOf(t))}`].filter(Boolean).join(', ');
    return h('div.pr-item', {}, h('i'), h('div', {}, h('div.pr-ln', {}, h('b', {}, String(t.title ?? '')), client && h('span.pr-cl', {}, client)), sub && h('small', {}, sub)));
  };
  const block = (title, rows, cls = '') => rows.length > 0 && h(`section${cls}`, {}, h('h2', {}, title), rows);
  // 업무 먼저, 생활은 뒤에(생활은 보조 줄에 '생활')
  const dayTodo = [...todo.filter(({ t }) => t.area !== 'life'), ...todo.filter(({ t }) => t.area === 'life')];
  const week = upcoming(date, today, items, memos, events);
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
        block(isToday ? '오늘 일정' : `${m}월 ${d}일 일정`, dayTodo.map(({ t, plan }) => task(t, plan)))),
      h('div', {},
        block(`일정${old}`, list.map((e) => h('div.pr-ev', {}, h('time', {}, eventTime(e)), h('div', {}, h('b', {}, eventTitle(e)), h('small', {}, String(e.calendar ?? '')))))),
        block('메모', notes.map((x) => h('div.pr-memo', {}, h('div.pr-ln', {}, h('b', {}, titleOf(x)), x.client && h('span.pr-cl', {}, x.client))))),
        week.length > 0 && h('section.pr-week', {}, h('h2', {}, '이번 주 다가오는 일정'), week))),
    h('div.pr-write', {}, h('h2', {}, '적을 곳'), h('div.pr-lines', {}, Array.from({ length: 30 }, () => h('i')))),
    // 문구 굵게, 말한 사람은 다음 줄. 인쇄물에서는 오른쪽 끝에 맞춘다
    quote && h('footer', {}, h('div', {}, quote.text, quote.source && h('small', {}, quote.source))));
}

// 메모 한 장(A4 세로, 흑백). 소제목·체크·글머리표를 종이에 맞게 옮기고, 남는 칸은 적을 곳.
// data: {memo, photo(id) → 이미지 주소 또는 null}
export function memoSheet({ memo, photo = () => null }) {
  const meta = [memo.date && `${parts(memo.date).y}년 ${monthDay(memo.date)} (${dayName(memo.date)})`,
    memo.client, TEMPLATES[kindOf(memo)]?.label].filter(Boolean);
  const lines = parseBody(memo.body);
  while (lines.length && lines.at(-1).type === 'text' && !lines.at(-1).text.trim()) lines.pop();
  const body = lines.map((l) => {
    if (l.type === 'head') return h('h2', {}, l.text);
    if (l.type === 'check') return h(`div.pm-ck${l.done ? '.done' : ''}`, {}, h('i', {}, l.done ? '✓' : ''), h('span', {}, l.text));
    if (l.type === 'bullet') return h('div.pm-bl', {}, h('i', {}, '•'), h('span', {}, l.text));
    if (l.type === 'photo') {
      const src = photo(l.id);
      return src ? h('img.pm-ph', { src, alt: l.alt || '사진' }) : h('p.pm-tx', {}, '(사진)');
    }
    return l.text.trim() ? h('p.pm-tx', {}, l.text) : h('p.pm-gap');
  });
  return h('div.pr.pm', {},
    h('header', {}, h('div', {}, h('h1', {}, titleOf(memo)), meta.length > 0 && h('p', {}, meta.join('  ·  ')))),
    h('div.pm-body', {}, body),
    h('div.pr-write', {}, h('h2', {}, '적을 곳'), h('div.pr-lines', {}, Array.from({ length: 30 }, () => h('i')))));
}

export function fillPrint(data) {
  const root = document.getElementById('print');
  replace(root, data && (data.memo ? memoSheet(data) : printSheet(data)));
  document.body.classList.toggle('has-sheet', !!data);
}

export function printNow() {
  // 안드로이드 앱(WebView)은 window.print()가 없어 네이티브 인쇄를 부른다.
  if (/TodoApp\//.test(navigator.userAgent)) location.href = 'todofile://print';
  else window.print();
}
