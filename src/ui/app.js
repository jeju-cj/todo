// 화면. design/GUIDE.md(v2), ATTACH.md, MEMO.md, ADD.md를 따른다.
import { isPhoto, liveAttachments, newAttachment } from '../core/attach.js';
import { companion } from '../core/companion.js';
import { addDays, daysInMonth, isValidDate, localDate, makeDate, parts, weekday } from '../core/dates.js';
import { alive, clientNames, dueBuckets, dueOf, groupByClient, isLate, onDay, openFirst, todayView } from '../core/filters.js';
import { calendarsOf, eventRange, eventsOn, eventTime, eventTitle, isShown, shownEvents, STALE_MS } from '../core/gcal.js';
import { hasHolidayData, holidayName, holidayShort } from '../core/holidays.js';
import { completeItem, createItem, editItem, newId, removeItem, reopenItem, stampAfter } from '../core/items.js';
import { aliveMemos, createMemo, isEmptyMemo, memosOn, titleOf } from '../core/memos.js';
import { quoteFor } from '../core/quotes.js';
import { isRepeating, weekdayList } from '../core/recurrence.js';
import { DEFAULT_PATH, isValidPath, isValidToken, START_VIEWS } from '../storage/store.js';
import { pull } from '../sync/github.js';
import { createAttachUi } from './attach.js';
import { h, icon, replace } from './dom.js';
import { createFiles, prepare } from './files.js';
import { clock, dayName, DAYS, dueLabel, longDate, monthDay, repeatText, stampText } from './format.js';
import { createMemoUi } from './memo.js';
import { fillPrint, printNow } from './print.js';

const TABS = [['today', '오늘'], ['work', '업무'], ['life', '생활'], ['note', '메모'], ['cal', '캘린더']];
const PHRASES = { work: ['전화하기', '견적 보내기', '방문', '발주 확인'], life: ['장보기', '병원 예약', '공과금', '운동'] };
const REPEAT_CHIPS = [['none', '없음'], ['daily', '매일'], ['weekdays', '평일'], ['weekly', '매주'], ['monthly', '매월']];
const NO_CLIENT = '거래처 없음';
const NEAR_DAILY = (t) => t.repeat === 'daily' || t.repeat === 'weekdays';
const isHoliday = (date) => weekday(date) === 0 || !!holidayName(date);
const dayTitle = (date) => `${monthDay(date)} ${dayName(date)}요일${holidayName(date) ? `, ${holidayName(date)}` : ''}`;

export function startApp({ store, sync, blobs, extras }) {
  const $ = (id) => document.getElementById(id);
  const wide = matchMedia('(min-width: 1100px)');
  const desktop = matchMedia('(min-width: 760px)');
  let today = localDate();
  const ui = {
    view: store.startView(), day: today, client: null, filter: null, seg: '거래처별', date: today, month: today.slice(0, 7),
    selected: null, showDone: {}, sheet: null, settings: null, toast: null, moreEvents: false,
    query: null, memoClient: null, memoSort: '최신순', detailMessages: [],
  };
  let composing = false;
  let waiting = false;
  let toastTimer;

  /* ---------- 동작 ---------- */
  function save(item) {
    store.put(item);
    sync.schedule();
  }
  function toast(message, undo) {
    clearTimeout(toastTimer);
    ui.toast = { message, undo };
    toastTimer = setTimeout(() => { ui.toast = null; renderToast(); }, 5000);
    renderToast();
  }
  const failed = (error) => {
    if (!(error instanceof RangeError)) console.error(error);
    toast(error instanceof RangeError ? error.message : '기기에 저장하지 못했습니다');
  };
  const guard = (fn) => (...args) => {
    try {
      const out = fn(...args);
      return out?.catch ? out.catch(failed) : out;
    } catch (error) { return failed(error); }
  };
  const files = createFiles({ store, blobs });
  const attach = createAttachUi({ store, sync, extras, files, render: () => render(), $ });
  const memo = createMemoUi({
    ui, store, sync, $, attach, files, toast, guard, wide, desktop,
    today: () => today,
    render: () => render(),
    row: (item, options) => row(item, options),
    gear: () => gear(),
    statusLine: (state) => statusLine(state),
    clients: () => clientList(),
    storeFiles,
    openTaskFromMemo,
  });
  const clientList = () => [...new Set([...clientNames(store.items()), ...aliveMemos(store.memos()).map((m) => m.client).filter(Boolean)])]
    .sort((a, b) => a.localeCompare(b, 'ko'));

  // 고른 파일을 줄여 기기에 넣고 첨부 정보를 만든다.
  async function storeFiles(list, recordId, have) {
    const { files: ready, messages } = await prepare(list, have);
    const attachments = [];
    for (const file of ready) {
      const att = newAttachment(file, recordId, store.config().path);
      try {
        await blobs.put(att.id, file);
      } catch {
        messages.push('기기에 공간이 없어 넣지 못했어요');
        break;
      }
      store.setFileState(att.id, 'wait');
      attachments.push(att);
    }
    return { attachments, messages };
  }

  // 바꾸고, 되돌리기 함수를 만든다.
  function change(before, after, message) {
    save(after);
    toast(message, guard(() => {
      const current = store.get(before.id);
      if (current?.updatedAt !== after.updatedAt) return toast('그 사이에 바뀌어 되돌리지 못했습니다');
      save({ ...before, updatedAt: stampAfter(current, Date.now()) });
      ui.toast = null;
      render();
    }));
    render();
  }
  const toggle = guard((id) => {
    const item = store.get(id);
    if (!item) return;
    if (item.done) { save(reopenItem(item)); return render(); }
    const next = completeItem(item);
    if (isRepeating(item)) return change(item, next, `완료, 다음 ${longDate(next.due)}`);
    save(next);
    render();
  });
  const remove = guard((id) => {
    const item = store.get(id);
    if (!item) return;
    ui.sheet = null;
    if (ui.selected === id) ui.selected = null;
    change(item, removeItem(item), '삭제했습니다');
  });

  function go(view, client = null) {
    memo.close(false);
    Object.assign(ui, { view, client, selected: null, day: today, query: null, moreEvents: false });
    render();
    $('main').scrollTop = 0;
    scrollTo(0, 0);
    $('fab').firstElementChild?.classList.remove('away');
  }

  /* ---------- 입력 시트 ---------- */
  function newForm(preset = {}) {
    const due = preset.due ?? (ui.view === '캘린더' ? ui.date : ui.view === '오늘' ? ui.day : today);
    return {
      id: null, kind: 'task', recordId: newId(), touched: false, daysTouched: false,
      area: ui.view === '생활' ? 'life' : 'work', title: '',
      client: ui.client ?? (ui.view === '업무' && ui.filter && ui.filter !== NO_CLIENT ? ui.filter : ''),
      due, repeat: 'none', weekdays: [weekday(due)], note: '', body: '',
      atts: [], pending: new Map(), removed: [], messages: [], ...preset,
    };
  }
  function openAdd(preset) {
    ui.sheet = newForm(preset);
    renderLayer();
  }
  function openTaskFromMemo(source, title) {
    const client = source.client || [...alive(store.items())].reverse().find((t) => t.client)?.client || '';
    openAdd({ title, area: 'work', client, due: source.date && source.date >= today ? source.date : today, memoId: source.id });
  }
  function openEdit(id) {
    const item = store.get(id);
    if (!item) return;
    const due = dueOf(item);
    const form = {
      id, kind: 'task', recordId: id, touched: false, daysTouched: false, area: item.area === 'life' ? 'life' : 'work',
      title: String(item.title ?? ''), client: String(item.client ?? ''), due: due ?? '',
      repeat: isRepeating(item) ? item.repeat : 'none',
      weekdays: weekdayList(item).length ? weekdayList(item) : [weekday(due ?? today)],
      note: String(item.note ?? ''), memoId: item.memoId,
    };
    ui.sheet = { ...form, original: form, atts: liveAttachments(item), pending: new Map(), removed: [], messages: [] };
    renderLayer();
  }
  function setForm(patch) {
    const f = ui.sheet;
    Object.assign(f, patch, { touched: true });
    if ('repeat' in patch && f.repeat !== 'none' && !f.due) f.due = today;
    if (('due' in patch || 'repeat' in patch) && !f.daysTouched && isValidDate(f.due)) f.weekdays = [weekday(f.due)];
    renderLayer();
  }
  // 창 안의 첨부 추가·삭제는 저장을 눌러야 반영한다.
  async function sheetAdd(list) {
    const f = ui.sheet;
    const { files: ready, messages } = await prepare(list, f.atts.length);
    if (ui.sheet !== f) return;
    for (const file of ready) {
      const att = newAttachment(file, f.recordId, store.config().path);
      f.pending.set(att.id, file);
      f.atts.push(att);
    }
    f.messages = messages;
    f.touched = f.touched || ready.length > 0;
    renderLayer();
  }
  function sheetRemove(att) {
    const f = ui.sheet;
    const at = f.atts.indexOf(att);
    f.atts.splice(at, 1);
    const entry = { att, undo: () => { f.removed = f.removed.filter((r) => r !== entry); f.atts.splice(at, 0, att); renderLayer(); } };
    if (!f.pending.has(att.id)) f.removed.push(entry);
    f.touched = true;
    f.messages = [];
    renderLayer();
    return entry;
  }
  function sheetDiscard(att) {
    const entry = sheetRemove(att);
    toast(`${isPhoto(att) ? '사진을' : '파일을'} 삭제했습니다`, () => { entry.undo(); ui.toast = null; renderToast(); });
  }
  async function storePending(f) {
    for (const att of f.atts) {
      const file = f.pending.get(att.id);
      if (!file) continue;
      try {
        await blobs.put(att.id, file);
      } catch {
        toast('기기에 공간이 없어 넣지 못했어요');
        return false;
      }
      store.setFileState(att.id, 'wait');
    }
    return true;
  }

  // 시트를 연 뒤 바꾼 값만 저장해, 그 사이 다른 기기에서 바뀐 값을 덮지 않는다.
  let saving = false;
  const submit = guard(async () => {
    const f = ui.sheet;
    if (!f || saving) return;
    saving = true;
    try {
      const added = f.atts.filter((a) => f.pending.has(a.id));
      if (f.kind === 'memo') {
        const value = { title: f.title, body: f.body, client: f.client, date: f.due || null, attachments: added };
        if (isEmptyMemo(value)) throw new RangeError('내용을 입력하세요');
        if (!await storePending(f)) return;
        store.putMemo(createMemo(value));
        sync.schedule();
        ui.sheet = null;
        toast(`메모를 저장했습니다: ${titleOf(value)}`);
        return render();
      }
      const value = {
        area: f.area, title: f.title, client: f.client, due: f.due || null, repeat: f.repeat, note: f.note,
        weekdays: f.repeat === 'weekly' ? f.weekdays : undefined,
      };
      if (!f.id) {
        const item = createItem({ ...value, ...(added.length ? { attachments: added } : {}), ...(f.memoId ? { memoId: f.memoId } : {}) }, { id: f.recordId });
        if (!await storePending(f)) return;
        save(item);
        ui.sheet = null;
        if (!f.memoId) ui.selected = item.id;
        toast(`저장했습니다: ${item.title}`);
        return render();
      }
      if (!await storePending(f)) return;
      const item = store.get(f.id);
      if (!item || item.deleted) { ui.sheet = null; toast('이미 삭제된 항목입니다'); return render(); }
      const was = f.original;
      const patch = {};
      for (const key of ['area', 'title', 'client', 'note']) if (f[key] !== was[key]) patch[key] = f[key];
      const daysChanged = f.repeat === 'weekly' && JSON.stringify(f.weekdays) !== JSON.stringify(was.weekdays);
      if (f.due !== was.due || f.repeat !== was.repeat || daysChanged) {
        Object.assign(patch, { due: value.due, repeat: f.repeat });
        if (f.repeat === 'weekly') patch.weekdays = f.weekdays;
      }
      const gone = new Set(f.removed.map((r) => r.att.id));
      if (added.length || gone.size) {
        patch.attachments = [...(item.attachments ?? []).map((a) => (gone.has(a.id) ? { ...a, deleted: true, at: Date.now() } : a)), ...added];
      }
      if (Object.keys(patch).length) save(editItem(item, patch));
      ui.sheet = null;
      render();
    } finally {
      saving = false;
    }
  });

  /* 상세 칸(PC)에서는 첨부를 바로 반영한다. */
  async function detailAdd(id, list) {
    const item = store.get(id);
    if (!item) return;
    const added = await storeFiles(list, id, liveAttachments(item).length);
    ui.detailMessages = added.messages;
    const current = store.get(id);
    if (added.attachments.length) save({ ...current, attachments: [...(current.attachments ?? []), ...added.attachments], updatedAt: stampAfter(current, Date.now()) });
    render();
  }
  function detailDiscard(id, att) {
    const set = guard((deleted) => {
      const item = store.get(id);
      save({ ...item, attachments: item.attachments.map((a) => (a.id === att.id ? { ...a, deleted, at: Date.now() } : a)), updatedAt: stampAfter(item, Date.now()) });
      render();
    });
    set(true);
    toast(`${isPhoto(att) ? '사진을' : '파일을'} 삭제했습니다`, () => { set(false); ui.toast = null; renderToast(); });
  }

  /* ---------- 조각 ---------- */
  const toggleButton = (key, label, pressed, onclick) =>
    h('button', { type: 'button', 'aria-pressed': String(pressed), 'data-k': key, onclick }, label);
  const field = (label, ...content) => h('div.f-row', {}, h('label', {}, label), content);

  // client: 거래처 이름 표시, date: 마감 표시(지난 마감은 항상 표시)
  function row(item, { client = true, date = false, plan = false } = {}) {
    const late = !plan && isLate(item, today);
    const meta = [];
    const add = (node) => { if (meta.length) meta.push(', '); meta.push(node); };
    if (client && item.area === 'work' && item.client) add(String(item.client));
    if (isRepeating(item)) add(repeatText(item));
    if ((date || late) && !plan && dueOf(item)) add(late ? h('span.late', {}, dueLabel(item, today)) : dueLabel(item, today));
    const atts = liveAttachments(item);
    const states = atts.map((a) => attach.stateOf(a));
    const open = () => {
      // 넓은 화면의 캘린더는 오른쪽 칸이 그날 목록이므로, 메모 화면에서는 상세 칸이 없으므로 바로 수정 창을 연다.
      if (!desktop.matches || ui.view === '메모' || (ui.view === '캘린더' && wide.matches)) return openEdit(item.id);
      ui.selected = item.id;
      ui.detailMessages = [];
      render();
    };
    const state = `${item.done ? '.done' : ''}${plan ? '.plan' : ''}${desktop.matches && ui.selected === item.id ? '.sel' : ''}`;
    return h(`div.row${state}`, {},
      h('button.tx', { type: 'button', 'data-k': `row-${item.id}`, onclick: open },
        h('b', {}, String(item.title ?? '')),
        (meta.length > 0 || atts.length > 0) && h('span.mt', {},
          isRepeating(item) && icon('rep'), meta.length > 0 && h('span', {}, meta),
          atts.length > 0 && h('span.clip', {}, icon('clip'), String(atts.length)),
          states.includes('fail') ? h('span.late.gap', {}, '첨부 올리기 실패') : states.includes('wait') && h('span.gap', {}, '올리기 대기'))),
      plan
        ? h('span.ck', { 'aria-hidden': 'true' }, h('i'))
        : h('button.ck', { type: 'button', 'data-k': `ck-${item.id}`, 'aria-label': `${item.done ? '완료 취소' : '완료'}: ${item.title}`, onclick: () => toggle(item.id) },
          h('i', {}, icon('check'))));
  }
  const group = (title, list, options, late = false) => list.length > 0 && [
    h(`h3${late ? '.late' : ''}`, {}, h('span', {}, title)),
    h('div', {}, list.map((t) => row(t, options))),
  ];
  const bucket = (g, options) => group(g.name === '지남' ? '지난 마감' : g.name, g.items,
    { ...options, date: g.name === '이번 주' || g.name === '나중' }, g.name === '지남');
  const empty = (text) => h('div.empty', {}, text, h('button.tbtn', { type: 'button', 'data-k': 'empty-add', onclick: () => openAdd() }, '새 할 일'));
  function doneBlock(key, list, options) {
    if (!list.length) return null;
    const open = !!ui.showDone[key];
    return [
      h('button.more', { type: 'button', 'data-k': 'done', 'aria-expanded': String(open), onclick: () => { ui.showDone[key] = !open; render(); } },
        open ? '완료 접기' : `완료 ${list.length}건 보기`),
      open && h('div', {}, [...list].sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).map((t) => row(t, options))),
    ];
  }
  const memoRow = (m, label) => h('div.row', {},
    h('button.tx', { type: 'button', 'data-k': `dm-${m.id}`, onclick: () => openMemo(m.id) },
      h('b', {}, titleOf(m)), h('span.mt', {}, [label, m.client].filter(Boolean).join(', '))),
    h('span.memo-ic', { 'aria-hidden': 'true' }, icon('note')));
  function openMemo(id) {
    ui.sheet = null;
    attach.close();
    if (ui.view !== '메모') Object.assign(ui, { view: '메모', client: null, selected: null, query: null });
    memo.open(id);
  }

  /* 구글 일정 */
  function calendarBox() {
    try { return store.box('gcal'); } catch { return { doc: null, state: '' }; }
  }
  const events = () => shownEvents(calendarBox().doc, store.shared().calendars);
  function eventMenu(e, date) {
    const when = `${longDate(e.start.slice(0, 10))} ${eventRange(e)}`;
    const [y, m, d] = date.split('-').map(Number);
    attach.sheetMenu(eventTitle(e), when, [
      { key: 'ev-open', icon: 'cal', label: '구글 캘린더에서 열기', onclick: () => window.open(`https://calendar.google.com/calendar/r/day/${y}/${m}/${d}`, '_blank', 'noopener') },
      { key: 'ev-task', icon: 'plus', label: '이 일정으로 할 일 만들기', onclick: () => openAdd({ title: eventTitle(e), due: date }) },
    ], h('p', {}, [e.location, e.calendar].filter(Boolean).join(', ')));
  }
  const eventRow = (e, date, i) => h('button.ev', { type: 'button', 'data-k': `ev-${date}-${i}`, onclick: () => eventMenu(e, date) },
    h('time', {}, eventTime(e)), h('u'), h('span', {}, h('b', {}, eventTitle(e)), h('small', {}, String(e.calendar ?? ''))));
  // 일정이 오래됐으면 그렇다고 알린다.
  function staleBand() {
    const box = calendarBox();
    const at = box.doc?.updatedAt;
    if (!at || Date.now() - at < STALE_MS) return null;
    return h('div.stale', { role: 'status' }, icon('warn'), h('span', {}, `일정이 ${monthDay(localDate(new Date(at)))} 기준이에요`),
      h('button.tbtn', { type: 'button', 'data-k': 'stale-refresh', onclick: () => sync.sync() }, '새로고침'));
  }

  // 칩·메뉴에는 남은 일이 있는 거래처만. 지금 고른 거래처는 남긴다.
  function activeClients(items, chosen) {
    const open = new Set(clientNames(items.filter((t) => !t.done)));
    return clientNames(items).filter((c) => open.has(c) || c === chosen);
  }

  // 동기화됨은 표시하지 않는다(설정에 마지막 시각).
  function statusLine(state) {
    const kind = sync.status().kind;
    const line = (name, text, label, onclick, bad) => h(`div.status${bad ? '.bad' : ''}`, { role: 'status' },
      name && icon(name), h('span', {}, text), label && h('button', { type: 'button', 'data-k': 'status', onclick }, label));
    if (!store.config().token) return line('off', '이 기기에만 저장 중', '연결', openSettings);
    if (kind === 'auth') return line('warn', '토큰을 다시 입력해 주세요', '설정', openSettings, true);
    if (kind === 'offline' || !navigator.onLine) return line('off', '오프라인, 이 기기에만 저장됨');
    if (kind === 'error') return line('warn', '저장 못 함, 기기에는 남아 있어요', '다시 시도', () => sync.sync(), true);
    if (Object.keys(state.pending).length || Object.keys(store.box('memos').pending).length || !state.lastSync) return line(null, '저장하는 중');
    return null;
  }

  /* ---------- 출력 ---------- */
  const printData = (date) => ({
    date, today, items: store.items(), memos: store.memos(), events: events(), updatedAt: calendarBox().doc?.updatedAt, quoteOn: store.quoteOn(),
  });
  // 오늘·날짜 화면은 보고 있는 날짜, 캘린더는 고른 날짜
  const printDate = () => (ui.view === '오늘' ? ui.day : ui.view === '캘린더' ? ui.date : null);
  const printDay = guard((date) => {
    fillPrint(printData(date));
    printNow();
  });
  const printButton = (date) => h('button.ib', { type: 'button', 'data-k': 'print', 'aria-label': '하루 일정 출력', onclick: () => printDay(date) }, icon('print'));
  function quoteBlock() {
    if (!store.quoteOn()) return null;
    const q = quoteFor(today);
    return h('div.quote', {}, q.text, q.source && h('small', {}, q.source));
  }

  /* ---------- 화면 ---------- */
  const gear = () => h('button.ib.gear', { type: 'button', 'data-k': 'set', 'aria-label': '설정', onclick: openSettings }, icon('gear'));
  const iconButton = (key, name, label, onclick) => h('button.ib', { type: 'button', 'data-k': key, 'aria-label': label, onclick }, icon(name));
  const titleHead = (title, count) => h('div.hd', {},
    h('div', {}, h('h1', {}, title), h('p', {}, `남은 일 ${count}건`)), h('div.r', {}, gear()));

  function selectDay(date) {
    ui.day = date;
    ui.selected = null;
    ui.moreEvents = false;
    render();
  }
  function weekStrip(items) {
    const start = addDays(ui.day, -weekday(ui.day));
    const memos = store.memos();
    let from = null;
    let swiped = false;
    return h('div.week.rule', {
      onpointerdown: (e) => { from = e.clientX; swiped = false; },
      onpointerup: (e) => {
        const dx = from === null ? 0 : e.clientX - from;
        from = null;
        if (Math.abs(dx) < 40) return;
        swiped = true;
        selectDay(addDays(ui.day, dx < 0 ? 7 : -7));
      },
      onpointercancel: () => { from = null; },
    }, [...DAYS].map((name, i) => {
      const date = addDays(start, i);
      const { real, plan } = onDay(items, date, today);
      const open = real.filter((t) => !t.done && dueOf(t) === date);
      const late = date < today && open.length > 0;
      const has = open.length > 0 || plan.some((t) => !NEAR_DAILY(t)) || memosOn(memos, date).length > 0;
      return h(`button${date === ui.day ? '.on' : ''}${date === today ? '.today' : ''}${isHoliday(date) ? '.hol' : ''}`, {
        type: 'button', 'data-k': `wk-${date}`, 'aria-pressed': String(date === ui.day),
        'aria-label': `${dayTitle(date)}${late ? ', 지난 마감 있음' : has ? ', 할 일 있음' : ''}`,
        onclick: () => { if (!swiped) selectDay(date); },
      }, name, h('b', {}, String(parts(date).d)), h(`u${late ? '.lt' : has ? '' : '.no'}`));
    }));
  }

  function todayScreen(items, state) {
    const { y, m, d } = parts(ui.day);
    const holiday = holidayName(ui.day);
    const header = [
      h('div.hd', {}, h('span.num', {}, String(d)),
        h('div', {}, h('h2', {}, `${dayName(ui.day)}요일`), h('p', {}, `${y}년 ${m}월${holiday ? `, ${holiday}` : ''}`)),
        h('div.r', {}, ui.day !== today && h('button.tbtn', { type: 'button', 'data-k': 'to-today', onclick: () => selectDay(today) }, '오늘로'), printButton(ui.day), gear())),
      weekStrip(items),
      statusLine(state),
      staleBand(),
    ];
    const list = eventsOn(events(), ui.day);
    const shown = ui.moreEvents ? list : list.slice(0, 3);
    const eventGroup = list.length > 0 && [
      h('h3', {}, h('span', {}, ui.day === today ? '오늘 일정' : '일정')),
      h('div', {}, shown.map((e, i) => eventRow(e, ui.day, i))),
      list.length > shown.length && h('button.more', { type: 'button', 'data-k': 'ev-more', onclick: () => { ui.moreEvents = true; render(); } }, `일정 ${list.length - shown.length}건 더 보기`),
    ];
    const memos = memosOn(store.memos(), ui.day);
    const memoGroup = memos.length > 0 && [h('h3', {}, h('span', {}, ui.day === today ? '오늘 메모' : '메모')), h('div', {}, memos.map((x) => memoRow(x)))];
    if (ui.day !== today) {
      const { real, plan } = onDay(items, ui.day, today);
      return [header, eventGroup, memoGroup,
        group('업무', openFirst(real.filter((t) => t.area !== 'life')), {}),
        group('생활', openFirst(real.filter((t) => t.area === 'life')), {}),
        group('반복 예정', plan, { plan: true }),
        !real.length && !plan.length && !list.length && !memos.length && empty('이날 할 일이 없습니다')];
    }
    const { groups } = todayView(items, today);
    const of = (name) => groups.find((g) => g.name === name)?.items ?? [];
    return [header,
      group('지난 마감', of('지남'), {}, true),
      eventGroup,
      group('오늘 업무', of('오늘').filter((t) => t.area !== 'life'), {}),
      memoGroup,
      group('오늘 생활', of('오늘').filter((t) => t.area === 'life'), {}),
      group('내일', of('내일'), {}),
      group('이번 주', of('이번 주'), { date: true }),
      !groups.length && !list.length && !memos.length && empty('오늘 할 일이 없습니다'),
      quoteBlock()];
  }

  function workScreen(items, state) {
    const work = alive(items).filter((t) => t.area !== 'life');
    if (ui.filter && ui.filter !== NO_CLIENT && !clientNames(work).includes(ui.filter)) ui.filter = null;
    const chosen = ui.client ?? (ui.filter === NO_CLIENT ? '' : ui.filter);
    const list = chosen === null ? work : work.filter((t) => String(t.client || '') === chosen);
    const open = list.filter((t) => !t.done);
    let content;
    if (!open.length) content = empty('업무가 없습니다');
    else if (ui.seg === '마감순') content = dueBuckets(open, today).map((g) => bucket(g, {}));
    else content = groupByClient(open).map((g) => [
      ui.client === null && h('h3.cl', {}, h('span', {}, g.client || NO_CLIENT), h('small', {}, String(g.items.length))),
      h('div', {}, openFirst(g.items).map((t) => row(t, { client: false, date: true }))),
    ]);
    const tab = (key, label, value) => toggleButton(key, label, ui.filter === value, () => { ui.filter = value; render(); });
    return [
      titleHead(ui.client ?? '업무', open.length),
      ui.client === null
        ? h('div.filter', {}, tab('c-all', '전체', null), activeClients(work, ui.filter).map((n) => tab(`c-${n}`, n, n)), tab('c-none', NO_CLIENT, NO_CLIENT))
        : h('div.rule.gap'),
      statusLine(state),
      h('div.sort', {}, ['거래처별', '마감순'].map((s) => toggleButton(`seg-${s}`, s, ui.seg === s, () => { ui.seg = s; render(); }))),
      content,
      doneBlock('work', list.filter((t) => t.done), {}),
    ];
  }

  function lifeScreen(items, state) {
    const life = alive(items).filter((t) => t.area === 'life');
    const groups = dueBuckets(life, today);
    return [
      titleHead('생활', life.filter((t) => !t.done).length),
      h('div.rule.gap'),
      statusLine(state),
      groups.length ? groups.map((g) => bucket(g, {})) : empty('생활 할 일이 없습니다'),
      doneBlock('life', life.filter((t) => t.done), {}),
    ];
  }

  // 칸 표시: 지남, 업무, 일정, 생활/예정, 메모 순으로 최대 4개
  function marksFor(items, date, lists) {
    const { real, plan } = onDay(items, date, today);
    const open = real.filter((t) => !t.done && dueOf(t) === date && !NEAR_DAILY(t));
    const planned = plan.filter((t) => !NEAR_DAILY(t));
    const late = date < today && open.length > 0;
    const marks = [
      late && 'x',
      !late && open.some((t) => t.area !== 'life') && 'w',
      eventsOn(lists.events, date).length > 0 && 'g',
      !late && open.some((t) => t.area === 'life') ? 'f' : planned.length > 0 && 'p',
      memosOn(lists.memos, date).length > 0 && 'sq',
    ].filter(Boolean);
    return { marks: marks.slice(0, 4), count: open.length + planned.length };
  }

  function calendar(items) {
    const [year, month] = ui.month.split('-').map(Number);
    const lists = { events: events(), memos: store.memos() };
    const cells = [...DAYS].map((d) => h('em', {}, d));
    for (let i = weekday(makeDate(year, month, 1)); i > 0; i--) cells.push(h('span'));
    for (let n = 1; n <= daysInMonth(year, month); n++) {
      const date = makeDate(year, month, n);
      const { marks, count } = marksFor(items, date, lists);
      cells.push(h(`button${date === ui.date ? '.on' : ''}${date === today ? '.today' : ''}${isHoliday(date) ? '.hol' : ''}`, {
        type: 'button', 'data-k': `d-${date}`, 'aria-pressed': String(date === ui.date),
        'aria-label': `${dayTitle(date)}, 할 일 ${count}건, 일정 ${eventsOn(lists.events, date).length}건, 메모 ${memosOn(lists.memos, date).length}건`,
        onclick: () => { ui.date = date; render(); },
      }, h('b', {}, String(n)), holidayName(date) && h('span.nm', {}, holidayShort(date)), h('span.mk', {}, marks.map((mark) => h(`i.${mark}`)))));
    }
    const legend = (mark, label) => h('span', {}, h(`i.${mark}`), label);
    return [
      h('div.cal', {}, cells),
      h('div.legend.rule', {}, legend('w', '업무'), legend('f', '생활'), legend('x', '지남'), legend('p', '예정'), legend('sq', '메모'), legend('g', '일정')),
      !hasHolidayData(year) && h('div.help', {}, `${year}년 공휴일 정보가 아직 없어요`),
    ];
  }

  function dayList(items, side) {
    const { real, plan } = onDay(items, ui.date, today);
    const list = eventsOn(events(), ui.date);
    const memos = memosOn(store.memos(), ui.date);
    const count = list.length + memos.length + real.length + plan.length;
    const at = calendarBox().doc?.updatedAt;
    return [
      h('h3', {}, h('span', {}, dayTitle(ui.date)), h('span', {}, side && at ? `갱신 ${clock(at)}` : `${count}건`), printButton(ui.date)),
      h('div', {}, list.map((e, i) => eventRow(e, ui.date, i)), memos.map((m) => memoRow(m, '메모')), real.map((t) => row(t)), plan.map((t) => row(t, { plan: true }))),
      !count && h('div.empty.small', {}, '이날 할 일이 없습니다'),
    ];
  }

  function calendarScreen(items, state) {
    const [year, month] = ui.month.split('-').map(Number);
    const move = (k) => () => {
      const total = year * 12 + month - 1 + k;
      ui.month = `${Math.floor(total / 12)}-${String(total % 12 + 1).padStart(2, '0')}`;
      ui.date = ui.month === today.slice(0, 7) ? today : `${ui.month}-01`;
      render();
    };
    return [
      h('div.hd', {}, h('span.num', {}, String(month)), h('div', {}, h('h2', {}, `${month}월`), h('p', {}, `${year}년`)),
        h('div.r', {}, iconButton('prev', 'prev', '이전 달', move(-1)), iconButton('next', 'next', '다음 달', move(1)), gear())),
      statusLine(state),
      staleBand(),
      calendar(items),
      !wide.matches && dayList(items),
    ];
  }

  function sideMenu(items) {
    const open = alive(items).filter((t) => !t.done);
    const { counts } = todayView(items, today);
    const button = (name, label, count, view, client = null) => h('button', {
      type: 'button', 'data-k': `s-${view}-${client ?? ''}`,
      'aria-current': ui.view === view && ui.client === client ? 'page' : undefined,
      onclick: () => go(view, client),
    }, name && icon(name), h('span', {}, label), h('span.n', {}, String(count)));
    const clients = activeClients(items, ui.client);
    return [
      button('today', '오늘', counts.late + counts.open, '오늘'),
      button('work', '업무', open.filter((t) => t.area !== 'life').length, '업무'),
      button('life', '생활', open.filter((t) => t.area === 'life').length, '생활'),
      button('note', '메모', aliveMemos(store.memos()).length, '메모'),
      button('cal', '캘린더', '', '캘린더'),
      clients.length > 0 && h('h3', {}, '거래처'),
      clients.map((c) => button(null, c, open.filter((t) => t.area === 'work' && t.client === c).length, '업무', c)),
      h('button.end', { type: 'button', 'data-k': 's-set', onclick: openSettings }, icon('gear'), h('span', {}, '설정')),
    ];
  }

  const sourceMemo = (memoId) => {
    const m = memoId && store.getMemo(memoId);
    return m && !m.deleted && field('원래 메모', h('button.link', { type: 'button', 'data-k': 'src-memo', onclick: () => openMemo(m.id) },
      icon('note'), h('span', {}, titleOf(m)), icon('next')));
  };

  function detailPanel(items) {
    const element = $('detail');
    const item = alive(items).find((t) => t.id === ui.selected);
    const inCalendar = ui.view === '캘린더' && wide.matches;
    element.classList.toggle('open', !wide.matches && !!item && ui.view !== '캘린더' && ui.view !== '메모');
    if (ui.view === '메모') return replace(element);
    if (inCalendar) return replace(element, dayList(items, true));
    if (!item) return replace(element, h('div.empty.small', {}, '할 일을 누르면 여기에 자세히 보입니다'));
    const text = (label, value, late) => value && field(label, h(`div.in${late ? '.late' : ''}`, {}, value));
    const due = dueOf(item);
    const late = isLate(item, today);
    const discard = (att) => detailDiscard(item.id, att);
    replace(element,
      h('div.dh', {}, h('h2', {}, String(item.title ?? '')),
        h('button.tbtn', { type: 'button', onclick: () => { ui.selected = null; render(); } }, '닫기')),
      sourceMemo(item.memoId),
      text('구분', item.area === 'life' ? '생활' : '업무'),
      text('거래처', item.area === 'work' && String(item.client || '')),
      text('마감', due ? `${longDate(due)}${late ? ', 지남' : ''}` : '날짜 없음', late),
      text('반복', repeatText(item)),
      text('상태', item.done && '완료'),
      text('메모', String(item.note || '')),
      h('div.f-row', {}, attach.area({ list: liveAttachments(item), pc: true, messages: ui.detailMessages, onAdd: (list) => detailAdd(item.id, list), onRemove: discard, onDiscard: discard })),
      h('div.pad', {}, h('button.btn.fill.wide', { type: 'button', 'data-k': 'p-edit', onclick: () => openEdit(item.id) }, '수정')),
      h('button.del', { type: 'button', 'data-k': 'p-del', onclick: () => remove(item.id) }, '할 일 삭제'));
  }

  function renderMain() {
    let state;
    try {
      state = store.load();
      store.memos();
    } catch {
      replace($('main'), h('div.status.bad', { role: 'alert' }, icon('warn'), h('span', {}, '기기에 저장된 데이터를 읽지 못했습니다. 덮어쓰지 않았습니다'),
        h('button', { type: 'button', onclick: openSettings }, '설정')));
      replace($('side')); replace($('detail')); replace($('nav')); replace($('fab'));
      return;
    }
    const items = state.doc.items;
    if (!desktop.matches && ui.client !== null) { ui.filter = ui.client || NO_CLIENT; ui.client = null; }
    $('app').classList.toggle('memo', ui.view === '메모');
    $('app').classList.toggle('today', ui.view === '오늘' && ui.day === today);
    const screen = { 오늘: todayScreen, 업무: workScreen, 생활: lifeScreen, 메모: memo.screen, 캘린더: calendarScreen }[ui.view];
    replace($('main'), screen(items, state));
    replace($('side'), desktop.matches ? sideMenu(items) : []);
    if (desktop.matches) detailPanel(items); else replace($('detail'));
    memo.renderEditor();
    replace($('nav'), TABS.map(([name, label]) => h('button', {
      type: 'button', 'data-k': `n-${label}`, 'aria-current': ui.view === label ? 'page' : undefined, onclick: () => go(label),
    }, icon(name), h('span', {}, label))));
    // + 버튼은 한 번만 만든다(스크롤 중 숨긴 상태를 유지).
    if (!$('fab').firstElementChild) $('fab').append(h('button.fab', { type: 'button', 'data-k': 'plus', onclick: plus }, icon('plus')));
    $('fab').firstElementChild.setAttribute('aria-label', ui.view === '메모' ? '새 메모' : '할 일 추가');
  }
  function plus() {
    if (ui.view !== '메모') return openAdd();
    memo.create({ client: ui.memoClient && ui.memoClient !== NO_CLIENT ? ui.memoClient : '' });
  }

  /* ---------- 시트 ---------- */
  function sheet() {
    const f = ui.sheet;
    const memoKind = f.kind === 'memo';
    const close = () => { ui.sheet = null; render(); };
    const input = (key, tag, props) => h(tag, {
      ...props, 'data-k': `f-${key}`, value: f[key], 'aria-label': props.label,
      oninput: (e) => { f[key] = e.target.value; f.touched = true; },
    });
    const options = (...children) => h('div.opts', {}, children);
    const title = input('title', 'input.title-in', {
      type: 'text', label: '제목', placeholder: memoKind ? '메모 제목' : '무엇을 할까요',
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submit(); },
    });
    const clients = clientList();
    const client = (memoKind || f.area === 'work') && field('거래처',
      input('client', 'input.in', { type: 'text', label: '거래처', placeholder: memoKind ? '거래처 (비워도 됩니다)' : '비워도 됩니다' }),
      !f.id && clients.length > 0 && options(clients.map((c) => toggleButton(`fc-${c}`, c, f.client === c, () => setForm({ client: c })))));
    const quick = memoKind ? [['오늘', today]] : [['오늘', today], ['내일', addDays(today, 1)], ['다음 주', addDays(today, 7 - ((weekday(today) + 6) % 7))]];
    const custom = !!f.due && !quick.some(([, value]) => value === f.due);
    const due = field(memoKind ? '날짜' : '마감', options(
      quick.map(([label, value]) => toggleButton(`q-${label}`, label, f.due === value, () => setForm({ due: value }))),
      h(`span.pick${custom ? '.on' : ''}`, {}, custom ? monthDay(f.due) : '날짜 선택',
        h('input', {
          type: 'date', 'data-k': 'f-due', value: f.due, 'aria-label': '날짜 직접 선택',
          onclick: (e) => { try { e.target.showPicker?.(); } catch { /* 지원하지 않는 브라우저 */ } },
          onchange: (e) => setForm(e.target.value ? { due: e.target.value } : { due: '', repeat: 'none' }),
        })),
      toggleButton('q-none', '없음', !f.due, () => setForm({ due: '', repeat: 'none' }))));
    const files_ = h('div.f-row', {}, attach.area({
      list: f.atts, removed: f.removed, messages: f.messages, pc: desktop.matches, onAdd: sheetAdd, onRemove: sheetRemove, onDiscard: sheetDiscard,
    }));
    const seg = !f.id && !f.memoId && h('div.seg', {}, [['task', '할 일'], ['memo', '메모']].map(([k, label]) =>
      toggleButton(`kind-${k}`, label, f.kind === k, () => setForm({ kind: k }))));
    let content;
    if (memoKind) content = [title, due, client, field('내용', input('body', 'textarea.in.tall', { label: '내용', placeholder: '내용을 적으세요' })), files_];
    else {
      const phrases = !f.id && !f.memoId && field('자주 쓰는 말', options(PHRASES[f.area].map((p) => toggleButton(`p-${p}`, p, f.title === p, () => setForm({ title: p })))));
      const area = field('구분', options([['work', '업무'], ['life', '생활']].map(([v, label]) => toggleButton(`a-${v}`, label, f.area === v, () => setForm({ area: v })))));
      const toggleDay = (w) => () => {
        const on = f.weekdays.includes(w);
        if (on && f.weekdays.length === 1) return;
        f.daysTouched = true;
        setForm({ weekdays: (on ? f.weekdays.filter((x) => x !== w) : [...f.weekdays, w]).sort((a, b) => a - b) });
      };
      const repeat = field('반복',
        options(REPEAT_CHIPS.map(([v, label]) => toggleButton(`r-${v}`, label, f.repeat === v, () => setForm({ repeat: v })))),
        f.repeat === 'weekly' && h('div.days', {}, [...DAYS].map((d, w) => toggleButton(`w-${w}`, d, f.weekdays.includes(w), toggleDay(w)))));
      const note = f.id && field('메모', input('note', 'textarea.in', { label: '메모' }));
      const del = f.id && h('button.del', { type: 'button', 'data-k': 'f-del', onclick: () => remove(f.id) }, '할 일 삭제');
      content = [title, phrases, sourceMemo(f.memoId), area, client, files_, due, repeat, note, del];
    }
    const name = f.id ? '수정' : memoKind ? '새 메모' : '새 할 일';
    return h('div.shade', { onclick: (e) => { if (e.target === e.currentTarget && !f.touched) close(); } },
      h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': name },
        h('div.sh', {}, h('button.tbtn', { type: 'button', 'data-k': 'f-cancel', onclick: close }, '취소'), seg || h('b', {}, name),
          h('button.tbtn', { type: 'button', 'data-k': 'f-save', onclick: submit }, '저장')),
        h('div.body', {}, content)));
  }

  /* ---------- 설정 ---------- */
  function openSettings() {
    const cfg = store.config();
    memo.flush();
    ui.sheet = null;
    ui.settings = { token: '', path: cfg.path, device: cfg.device, result: null };
    ui.toast = null;
    renderToast();
    renderLayer();
  }
  const result = (text, bad = false) => { if (ui.settings) { ui.settings.result = { text, bad }; renderLayer(); } };

  async function checkConnection() {
    const s = ui.settings;
    const token = s.token.trim() || store.config().token;
    if (!token) return result('토큰을 먼저 입력해 주세요', true);
    if (!isValidToken(token) || !isValidPath(s.path.trim())) return result('토큰 또는 파일 경로의 형식을 확인해 주세요', true);
    try {
      const res = await pull((...a) => fetch(...a), { token, path: s.path.trim() });
      result(res.type === 'missing' ? '파일이 없어요. 첫 저장 때 만들어집니다' : `연결됐어요 (${clock(Date.now())})`);
    } catch (error) {
      result(error.kind === 'auth' ? '토큰이 맞지 않거나 권한이 없어요'
        : error.kind === 'offline' ? '인터넷에 연결할 수 없어요' : error.message, true);
    }
  }
  const saveToken = guard(() => {
    const token = ui.settings.token.trim();
    if (!isValidToken(token)) return result('토큰 형식을 확인해 주세요', true);
    store.setSetting('token', token);
    store.forgetRemote();
    ui.settings.token = '';
    result('저장됨');
    sync.sync();
  });
  const clearToken = guard(() => {
    store.setSetting('token', '');
    ui.settings.token = '';
    result('토큰을 지웠습니다. 이 기기에만 저장합니다');
    sync.sync();
  });
  const saveSettings = guard(() => {
    const path = ui.settings.path.trim() || DEFAULT_PATH;
    if (!isValidPath(path)) return result('파일 경로는 todos.json 처럼 .json으로 끝나야 합니다', true);
    const changed = path !== store.config().path;
    store.setSetting('path', path === DEFAULT_PATH ? '' : path);
    store.setSetting('device', ui.settings.device.trim().slice(0, 20));
    if (changed) store.forgetRemote();
    ui.settings = null;
    render();
    sync.sync();
  });
  const share = guard((patch) => {
    store.setShared(patch);
    sync.schedule();
    render();
  });

  function startViewField() {
    const current = store.startView();
    const waitingSync = store.box('settings').pending && (!store.config().token || !navigator.onLine || ['error', 'offline', 'auth'].includes(sync.status().kind));
    return field('첫 화면',
      h('div.opts', {}, START_VIEWS.map((v) => toggleButton(`sv-${v}`, v, current === v, () => share({ startView: v })))),
      h('div.cap', {}, waitingSync ? '이 기기에만 저장됨, 연결되면 맞춥니다' : '폰과 PC에 같이 적용돼요. 다음에 열 때부터'));
  }
  function googleField() {
    const box = calendarBox();
    const label = '구글 캘린더 (읽기만 해요)';
    const busy = sync.status().kind === 'syncing';
    const refreshButton = (text) => h('button.tbtn', { type: 'button', 'data-k': 'g-refresh', disabled: !store.config().token, onclick: () => sync.sync() }, text);
    if (!box.doc) {
      if (!store.config().token) return field(label, h('div.cap', {}, 'GitHub 토큰을 저장하면 일정을 받아올 수 있어요'));
      if (box.state === 'error' || box.state === '') {
        return field(label, h('div.cap', {}, busy ? '불러오는 중' : '일정을 불러오지 못했어요'), !busy && refreshButton('다시 시도'));
      }
      return field(label, h('div.cap', {}, '아직 일정 파일이 없어요. PC에서 설치 안내(gcal 폴더의 README)대로 Apps Script를 설치하면 캘린더와 오늘 화면에 일정이 보여요. 일정은 고치지 않아요.'), refreshButton('새로고침'));
    }
    const choices = store.shared().calendars ?? {};
    const calendars = calendarsOf(box.doc);
    const at = box.doc.updatedAt;
    return field(label,
      h('div.gline', {}, h('span.cap', {}, busy ? '불러오는 중' : at ? `마지막 갱신 ${stampText(at, today)}` : ''), refreshButton('새로고침')),
      at && Date.now() - at > STALE_MS && h('div.cap', {}, `일정이 ${monthDay(localDate(new Date(at)))} 기준이에요`),
      calendars.map((c) => h(`button.sw${isShown(c, choices) ? '.on' : ''}`, {
        type: 'button', role: 'switch', 'aria-checked': String(isShown(c, choices)), 'data-k': `g-${c.id}`,
        onclick: () => share({ calendars: { ...choices, [c.id]: !isShown(c, choices) } }),
      }, h('span', {}, String(c.name ?? c.id)), h('i'))),
      calendars.length > 0 && !calendars.some((c) => isShown(c, choices)) && h('div.cap', {}, '보여 줄 달력을 켜 주세요'));
  }

  function settings() {
    const s = ui.settings;
    const saved = !!store.config().token;
    const input = (key, props) => h('input.in', {
      ...props, 'data-k': `s-${key}`, value: s[key], 'aria-label': props.label,
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      oninput: (e) => { s[key] = e.target.value; },
    });
    let lastSync = 0;
    try { lastSync = store.load().lastSync; } catch { /* 읽지 못하면 표시하지 않는다 */ }
    const close = () => { ui.settings = null; render(); };
    return h('div.shade', { onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      h('div.sheet.settings', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '설정' },
        h('div.sh', {}, h('span.tbtn'), h('b', {}, '설정'), h('button.tbtn', { type: 'button', 'data-k': 's-close', onclick: close }, '닫기')),
        h('div.body', {},
          startViewField(),
          h('div.f-row', {}, h(`button.sw${store.quoteOn() ? '.on' : ''}.first`, {
            type: 'button', role: 'switch', 'aria-checked': String(store.quoteOn()), 'data-k': 'set-quote', onclick: () => share({ quote: !store.quoteOn() }),
          }, h('span', {}, '오늘의 한마디'), h('i'))),
          googleField(),
          field(saved ? 'GitHub 토큰, 저장됨' : 'GitHub 토큰',
            input('token', { type: 'password', label: 'GitHub 토큰', placeholder: saved ? '새 토큰으로 바꿀 때만 입력' : '토큰 붙여넣기' }),
            h('div.two', {},
              h('button.btn.fill', { type: 'button', 'data-k': 's-save', onclick: saveToken }, '토큰 저장'),
              h('button.btn', { type: 'button', 'data-k': 's-check', onclick: checkConnection }, '연결 확인')),
            s.result && h(`div.mt.res${s.result.bad ? '.bad' : ''}`, { role: 'status' }, s.result.text),
            saved && lastSync > 0 && h('div.mt', {}, `마지막 동기화 ${clock(lastSync)}`)),
          field('파일 경로', input('path', { type: 'text', label: '파일 경로' }), h('div.mt', {}, `시험할 때는 todos-test.json (메모는 ${companion('todos-test.json', 'memos')})`)),
          field('기기 이름', input('device', { type: 'text', label: '기기 이름', placeholder: '폰, PC' })),
          h('div.pad', {}, h('button.btn.fill.wide', { type: 'button', 'data-k': 's-apply', onclick: saveSettings }, '설정 저장')),
          h('div.help', {}, h('b', {}, '토큰 발급 방법'),
            h('ol', {}, ['GitHub → Settings → Developer settings', 'Fine-grained tokens → Generate', 'Resource owner: jeju-cj',
              'Only select repositories: todo-data', 'Contents: Read and write'].map((x) => h('li', {}, x))),
            '토큰은 이 기기에만 저장됩니다. 채팅이나 파일로 보내지 마세요.'),
          h('button.del', { type: 'button', 'data-k': 's-clear', disabled: !saved, onclick: clearToken }, '토큰 지우기'))));
  }

  function renderLayer() {
    const layer = $('layer');
    const scroller = () => layer.querySelector('.body');
    const top = scroller()?.scrollTop ?? 0;
    replace(layer, ui.settings ? settings() : ui.sheet ? sheet() : null);
    if (scroller()) scroller().scrollTop = top;
  }
  function renderToast() {
    const t = ui.toast;
    replace($('toast'), t && h('div.toast', {}, h('span', {}, t.message),
      t.undo && h('button.tbtn', { type: 'button', onclick: t.undo }, '되돌리기')));
  }
  function render() {
    if (composing) { waiting = true; return; } // 한글 조합 중에는 다시 그리지 않는다
    renderMain();
    renderLayer();
  }
  // 동기화로 바뀐 내용은 목록만 다시 그린다(입력 중인 시트는 건드리지 않는다).
  function refresh() {
    if (composing) { waiting = true; return; }
    renderMain();
    if (ui.settings) renderLayer();
  }

  addEventListener('compositionstart', () => { composing = true; });
  addEventListener('compositionend', () => {
    composing = false;
    if (waiting) { waiting = false; setTimeout(refresh); }
  });
  // 아래로 스크롤하는 동안 + 버튼을 숨기고, 멈추거나 위로 올리면 다시 보인다.
  let lastY = 0;
  let stopTimer;
  function onScroll() {
    const fab = $('fab').firstElementChild;
    if (!fab) return;
    const y = desktop.matches ? $('main').scrollTop : scrollY;
    if (y > lastY + 4 && document.activeElement !== fab) fab.classList.add('away');
    else if (y < lastY - 4) fab.classList.remove('away');
    lastY = y;
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => fab.classList.remove('away'), 600);
  }
  addEventListener('scroll', onScroll, { passive: true });
  $('main').addEventListener('scroll', onScroll, { passive: true });
  addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea');
    const free = !ui.sheet && !ui.settings && !attach.isOpen();
    if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && free && !typing) {
      e.preventDefault();
      plus();
      return;
    }
    if (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey) && free && ui.view === '메모') {
      e.preventDefault();
      memo.search();
      return;
    }
    if (e.key !== 'Escape' || e.isComposing) return;
    if (attach.isOpen()) return attach.close();
    if (ui.sheet) ui.sheet = null;
    else if (ui.settings) ui.settings = null;
    else if (memo.isOpen()) return memo.close();
    else ui.selected = null;
    render();
  });
  // PC: 파일을 끌어다 놓거나 붙여넣기. 브라우저가 파일을 열지 않게 막는다.
  const addToOpen = (list) => {
    if (ui.sheet) return sheetAdd(list);
    if (memo.isOpen()) return memo.addFiles(list);
    if (ui.selected) return detailAdd(ui.selected, list);
  };
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files.length) addToOpen([...e.dataTransfer.files]);
  });
  addEventListener('paste', (e) => {
    const list = [...(e.clipboardData?.files ?? [])];
    if (!list.length) return;
    e.preventDefault();
    addToOpen(list);
  });
  // Ctrl+P도 같은 모양으로 인쇄한다(오늘·날짜·캘린더 화면).
  addEventListener('beforeprint', guard(() => {
    const date = !ui.sheet && !ui.settings && printDate();
    fillPrint(date ? printData(date) : null);
  }));
  // 안드로이드 위젯에서 들어오는 신호
  addEventListener('todo:add', (e) => {
    e.preventDefault();
    if (ui.sheet || ui.settings) return;
    memo.close();
    openAdd();
  });
  addEventListener('todo:today', (e) => {
    e.preventDefault();
    if (!ui.sheet && !ui.settings) go('오늘');
  });

  function tick() {
    const now = localDate();
    if (now === today) return;
    if (ui.date === today) Object.assign(ui, { date: now, month: now.slice(0, 7) });
    if (ui.day === today) ui.day = now;
    today = now;
    refresh();
  }
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') memo.flush(); tick(); sync.poll(); });
  addEventListener('pagehide', () => memo.flush());
  addEventListener('online', () => { sync.sync(); refresh(); });
  addEventListener('offline', refresh);
  addEventListener('storage', refresh);
  wide.addEventListener('change', render);
  desktop.addEventListener('change', render);
  setInterval(() => { tick(); if (document.visibilityState === 'visible') sync.poll(); }, 30000);

  render();
  sync.sync();
  return { refresh, busy: () => !!(ui.sheet || ui.settings || memo.isOpen()) };
}
