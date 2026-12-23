// gcal.json (읽기 전용, Apps Script가 만든다).
// {schema:1, updatedAt, calendars:[{id,name}], events:[{id,title,start,end,allDay,location,calendarId,calendar}]}
// start·end는 'YYYY-MM-DD'(종일, end 포함) 또는 'YYYY-MM-DDTHH:mm'(한국 시간)
export const STALE_MS = 24 * 3600000;
const HOLIDAY_CALENDAR = /대한민국의 휴일|Holidays in South Korea/;

export const calendarsOf = (doc) => (Array.isArray(doc?.calendars) ? doc.calendars.filter((c) => c && c.id) : []);
// 따로 정하지 않으면 켠다. 휴일 달력은 앱 공휴일과 겹치므로 끈다.
export const isShown = (calendar, choices) => choices?.[calendar.id] ?? !HOLIDAY_CALENDAR.test(calendar.name ?? '');
export function shownEvents(doc, choices) {
  const off = new Set(calendarsOf(doc).filter((c) => !isShown(c, choices)).map((c) => c.id));
  return (Array.isArray(doc?.events) ? doc.events : []).filter((e) => !off.has(e?.calendarId));
}

export function eventsOn(events, date) {
  return events
    .filter((e) => typeof e?.start === 'string' && e.start.slice(0, 10) <= date && date <= String(e.end || e.start).slice(0, 10))
    .sort((a, b) => Number(isAllDay(b, date)) - Number(isAllDay(a, date)) || a.start.localeCompare(b.start));
}
// 여러 날에 걸친 일정은 '종일'
export const isAllDay = (e) => !!e.allDay || e.start.length <= 10 || String(e.end || e.start).slice(0, 10) !== e.start.slice(0, 10);

export function clockText(value) { // 'YYYY-MM-DDTHH:mm' → '오전 10:00'
  const [h, m] = value.slice(11, 16).split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')}`;
}
export const eventTime = (e) => (isAllDay(e) ? '종일' : clockText(e.start));
export const eventRange = (e) => (isAllDay(e) ? '종일'
  : `${clockText(e.start)}${e.end && e.end !== e.start ? ` - ${clockText(e.end)}` : ''}`);
export const eventTitle = (e) => String(e.title || '').trim() || '일정 있음';
