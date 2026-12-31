// 화면. design/GUIDE.md(v2), ATTACH.md, MEMO.md, ADD.md를 따른다.
import { isPhoto, liveAttachments, newAttachment } from '../core/attach.js';
import { companion } from '../core/companion.js';
import { addDays, isValidDate, localDate, parts, weekday } from '../core/dates.js';
import { alive, clientNames, dueBuckets, dueOf, groupByClient, isLate, onDay, openFirst, todayView } from '../core/filters.js';
import { calendarsOf, eventRange, eventsOn, eventTime, eventTitle, isShown, shownEvents, STALE_MS } from '../core/gcal.js';
import { holidayName, holidayShort } from '../core/holidays.js';
import { clientCounts, completeItem, createItem, editItem, newId, removeItem, renameClient, reopenItem, stampAfter } from '../core/items.js';
import { BACKUP_MAX, backupName, makeBackup, planImport, readBackup } from '../core/backup.js';
import { aliveMemos, createMemo, expiredTrash, isEmptyMemo, memosOn, titleOf, wipeMemo } from '../core/memos.js';
import { quoteFor } from '../core/quotes.js';
import { shouldReopen } from '../core/reopen.js';
import { isRepeating, weekdayList } from '../core/recurrence.js';
import { DEFAULT_PATH, isValidPath, isValidToken, START_VIEWS } from '../storage/store.js';
import { pull } from '../sync/github.js';
import { disconnectGoogle, markAllForUpload } from '../sync/connect.js';
import { createAttachUi } from './attach.js';
import { createBackStack } from './back.js';
import { h, icon, replace } from './dom.js';
import { createFiles, prepare } from './files.js';
import { googleOn, signIn } from './google-link.js';
import { clock, dayName, DAYS, dday, dueLabel, longDate, monthDay, repeatText, stampText } from './format.js';
import { createMemoUi } from './memo.js';
import * as motion from './motion.js';
import { createThemePicker } from './themepicker.js';
import { createWeekBox } from './weekbox.js';
import { createPanels } from './panels.js';
import { fillPrint, printNow } from './print.js';

const TABS = [['today', '오늘'], ['work', '업무'], ['life', '생활'], ['note', '메모']];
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
    view: store.startView(), day: today, client: null, filter: null, seg: '거래처별',
    selected: null, showDone: {}, sheet: null, settings: null, toast: null, moreEvents: false,
    query: null, memoClient: null, memoKind: null, trash: false, memoSort: '최신순', detailMessages: [], rename: null,
  };
  let composing = false;
  let waiting = false;
  let toastTimer;
  let holdTimer = null;    // 목록을 잠깐 그대로 두는 중(체크·삭제·저장 직후)
  const held = new Map();  // 그동안 완료한 반복 항목: 다시 누르면 되돌린다
  let shownLayer = null;   // 지금 떠 있는 시트 종류
  let openedAt = 0;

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
  // 목록만 다시 그리면서 줄을 새 위치로 미끄러뜨린다.
  function flipMain(draw = renderMain) {
    if (composing) { waiting = true; return; }
    const before = motion.snapshot($('main'));
    draw();
    motion.flip($('main'), before);
  }
  function holdMain(ms, then = () => flipMain()) {
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { holdTimer = null; then(); }, ms);
  }
  // 시트를 닫은 뒤에 목록을 바꾼다. 저장은 이미 끝났다.
  function closeThenDraw() {
    renderLayer();
    if (motion.calm()) return flipMain();
    holdMain(motion.SHEET_GAP);
  }

  const files = createFiles({ store, blobs });
  const attach = createAttachUi({ store, sync, extras, files, render: () => render(), changed: () => back.sync(), toast, $ });
  const memo = createMemoUi({
    ui, store, sync, $, attach, files, toast, guard, wide, desktop,
    today: () => today,
    render: () => render(),
    row: (item, options) => row(item, options),
    gear: () => gear(),
    statusLine: (state) => statusLine(state),
    clients: () => clientList(),
    storeFiles,
    storePrepared,
    openTaskFromMemo,
    openTask: (id) => openEdit(id),
    renameClient: (name) => openRename(name),
    composing: () => composing,
  });
  const clientList = () => [...new Set([...clientNames(store.items()), ...aliveMemos(store.memos()).map((m) => m.client).filter(Boolean)])]
    .sort((a, b) => a.localeCompare(b, 'ko'));

  // 고른 파일을 줄여 기기에 넣고 첨부 정보를 만든다.
  async function storeFiles(list, recordId, have) {
    const { files: ready, messages } = await prepare(list, have);
    const stored = await storePrepared(ready, recordId);
    return { attachments: stored.attachments, messages: [...messages, ...stored.messages] };
  }
  async function storePrepared(ready, recordId) {
    const messages = [];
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

  // 되돌리기 알림을 띄운다.
  function offerUndo(before, after, message) {
    toast(message, guard(() => {
      const current = store.get(before.id);
      if (current?.updatedAt !== after.updatedAt) return toast('그 사이에 바뀌어 되돌리지 못했습니다');
      save({ ...before, updatedAt: stampAfter(current, Date.now()) });
      ui.toast = null;
      flipMain(render);
    }));
  }
  // 누른 줄의 체크 모양만 먼저 바꾼다. 줄은 잠시 뒤에 옮긴다.
  function markRow(id, done) {
    for (const button of document.querySelectorAll(`#app [data-k="ck-${id}"]`)) {
      button.closest('.row').classList.toggle('done', done);
      button.setAttribute('aria-label', `${done ? '완료 취소' : '완료'}: ${store.get(id).title}`);
      if (done) motion.popCheck(button.firstElementChild);
    }
    holdMain(motion.CHECK_HOLD);
  }
  const toggle = guard((id) => {
    const item = store.get(id);
    if (!item || item.deleted) return;
    const was = held.get(id);
    if (was && was.after.updatedAt === item.updatedAt) {
      held.delete(id);
      save({ ...was.before, updatedAt: stampAfter(item, Date.now()) });
      ui.toast = null;
      renderToast();
      return markRow(id, false);
    }
    if (item.done) { save(reopenItem(item)); return markRow(id, false); }
    const next = completeItem(item);
    save(next);
    if (isRepeating(item)) {
      held.set(id, { before: item, after: next });
      offerUndo(item, next, `완료, 다음 ${longDate(next.due)}`);
    }
    markRow(id, true);
  });
  const remove = guard((id) => {
    const item = store.get(id);
    if (!item || item.deleted) return;
    const fromSheet = !!ui.sheet;
    ui.sheet = null;
    if (ui.selected === id) ui.selected = null;
    const after = removeItem(item);
    save(after);
    offerUndo(item, after, '삭제했습니다');
    renderLayer();
    if (desktop.matches) detailPanel(store.items());
    const line = $('main').querySelector(`[data-k="row-${id}"]`)?.closest('.row');
    if (!line || motion.calm()) return flipMain();
    line.style.pointerEvents = 'none';
    holdMain(fromSheet ? motion.SHEET_GAP : 0, () => {
      motion.leaveRow(line);
      holdMain(200);
    });
  });

  // animated: 사용자가 탭·메뉴를 누른 경우
  function go(view, client = null, animated = false) {
    const moved = view !== ui.view || client !== ui.client;
    memo.close(false);
    ui.trash = false;
    Object.assign(ui, { view, client, selected: null, day: today, query: null, moreEvents: false });
    render();
    $('main').scrollTop = 0;
    scrollTo(0, 0);
    $('fab').firstElementChild?.classList.remove('away');
    if (animated && moved) motion.enterScreen($('main'));
  }

  /* ---------- 입력 시트 ---------- */
  function newForm(preset = {}) {
    // 새 할 일의 마감은 '없음'이 기본. 달력에서 다른 날을 골라 둔 채 만들면 그 날짜.
    const due = preset.due ?? (ui.view === '오늘' && ui.day !== today ? ui.day : '');
    return {
      id: null, kind: 'task', recordId: newId(), touched: false, daysTouched: false,
      area: ui.view === '생활' ? 'life' : 'work', title: '',
      client: ui.client ?? (ui.view === '업무' && ui.filter && ui.filter !== NO_CLIENT ? ui.filter : ''),
      due, baseDue: due, repeat: 'none', weekdays: [weekday(due || today)], note: '', body: '',
      atts: [], pending: new Map(), removed: [], messages: [], ...preset,
    };
  }
  function openAdd(preset) {
    ui.sheet = newForm(preset);
    renderLayer();
  }
  // preset: 다음 연락일처럼 마감·거래처를 정해서 열 때
  function openTaskFromMemo(source, title, onSaved, preset = {}) {
    const client = source.client || [...alive(store.items())].reverse().find((t) => t.client)?.client || '';
    openAdd({ title, area: 'work', client, due: source.date && source.date > today ? source.date : '', memoId: source.id, onSaved, ...preset });
  }
  function openEdit(id) {
    const item = store.get(id);
    if (!item || item.deleted) return;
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
    if ('due' in patch) f.dueSet = true;
    // 메모의 날짜는 오늘이 기본. 날짜를 직접 고르기 전에는 종류에 따라 바꾼다.
    if ('kind' in patch && !f.id && !f.dueSet) f.due = f.kind === 'memo' ? f.baseDue || today : f.baseDue;
    if ('repeat' in patch && f.repeat !== 'none' && !f.due) f.due = today;
    if (('due' in patch || 'repeat' in patch) && !f.daysTouched && isValidDate(f.due)) f.weekdays = [weekday(f.due)];
    renderLayer();
    autoSave(f);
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
    autoSave(f);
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
    autoSave(f);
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
        return closeThenDraw();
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
        f.onSaved?.(item);
        if (!f.memoId) ui.selected = item.id;
        toast(`저장했습니다: ${item.title}`);
        return closeThenDraw();
      }
      clearTimeout(autoTimer);
      if (!await persistEdit(f)) return;
      ui.sheet = null;
      closeThenDraw();
    } finally {
      saving = false;
    }
  });

  // 수정 창: 바꾼 값만 저장하고(다른 기기 값은 덮지 않음) 창은 그대로 둔다. 저장 버튼 없이 자동으로 부른다.
  async function persistEdit(f) {
    if (!f.title.trim()) return false; // 제목을 다 지운 동안은 저장하지 않는다
    const added = f.atts.filter((a) => f.pending.has(a.id));
    if (!await storePending(f)) return false;
    const item = store.get(f.id);
    if (!item || item.deleted) { if (ui.sheet === f) ui.sheet = null; toast('이미 삭제된 항목입니다'); render(); return false; }
    const was = f.original;
    const patch = {};
    for (const key of ['area', 'title', 'client', 'note']) if (f[key] !== was[key]) patch[key] = f[key];
    const daysChanged = f.repeat === 'weekly' && JSON.stringify(f.weekdays) !== JSON.stringify(was.weekdays);
    if (f.due !== was.due || f.repeat !== was.repeat || daysChanged) {
      Object.assign(patch, { due: f.due || null, repeat: f.repeat });
      if (f.repeat === 'weekly') patch.weekdays = f.weekdays;
    }
    const gone = new Set(f.removed.map((r) => r.att.id));
    if (added.length || gone.size) {
      patch.attachments = [...(item.attachments ?? []).map((a) => (gone.has(a.id) ? { ...a, deleted: true, at: Date.now() } : a)), ...added];
    }
    if (Object.keys(patch).length) {
      save(editItem(item, patch));
      f.savedAt = Date.now();
    }
    f.original = { ...was, area: f.area, title: f.title, client: f.client, due: f.due, repeat: f.repeat, weekdays: [...f.weekdays], note: f.note };
    f.pending.clear();
    f.removed = [];
    return true;
  }
  let autoTimer = null;
  // 수정 창에서 값을 바꾸면 잠깐 뒤 저장(한글 조합 중이면 기다린다)
  function autoSave(f = ui.sheet) {
    if (!f?.id || f.kind !== 'task') return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(guard(async () => {
      if (composing) return autoSave(f);
      if (ui.sheet !== f || saving) return;
      saving = true;
      try {
        if (await persistEdit(f)) { flipMain(); if (ui.sheet === f) renderLayer(); }
      } finally { saving = false; }
    }), 600);
  }
  // 수정 창 닫기: 남은 변경을 먼저 저장
  const closeEdit = guard(async () => {
    const f = ui.sheet;
    clearTimeout(autoTimer);
    if (f?.id && f.kind === 'task' && f.touched) await persistEdit(f);
    if (ui.sheet === f) ui.sheet = null;
    render();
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
    // 거래처는 제목 줄 오른쪽 끝에 따로 둔다
    const clientName = client && item.area === 'work' && item.client ? String(item.client) : '';
    if (isRepeating(item)) add(repeatText(item));
    if ((date || late) && !plan && dueOf(item)) add(late ? h('span.late', {}, dueLabel(item, today)) : dueLabel(item, today));
    const atts = liveAttachments(item);
    const states = atts.map((a) => attach.stateOf(a));
    const open = () => {
      // 메모 화면에는 상세 칸이 없으므로 바로 수정 창을 연다.
      if (!desktop.matches || ui.view === '메모') return openEdit(item.id);
      flushDetail();
      ui.selected = item.id;
      ui.detailMessages = [];
      ui.detailSavedAt = 0;
      ui.detailOpen = new Set();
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
      clientName && h('span.rcl', { title: clientName, onclick: open }, clientName),
      !plan && ddayBadge(item),
      plan
        ? h('span.ck', { 'aria-hidden': 'true' }, h('i'))
        : h('button.ck', { type: 'button', 'data-k': `ck-${item.id}`, 'aria-label': `${item.done ? '완료 취소' : '완료'}: ${item.title}`, onclick: () => toggle(item.id) },
          h('i', {}, icon('check'))));
  }
  // 마감 D-day 표시: 지남은 빨간색, 오늘은 진하게, 3일 안은 보통, 그 뒤는 흐리게
  function ddayBadge(item) {
    const { text, n } = dday(item, today);
    if (!text) return null;
    const tone = n < 0 ? '.late' : n === 0 ? '.now' : n <= 3 ? '.near' : '';
    return h(`span.dd${tone}`, { 'aria-label': n < 0 ? `마감 ${-n}일 지남` : n === 0 ? '오늘 마감' : `마감 ${n}일 전` }, text);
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
    ui.trash = false;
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
    if (kind === 'auth' && store.config().provider === 'google') return line('warn', '구글 연결이 끊겼어요', '다시 연결', () => signIn(store), true);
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
  // 오늘·날짜 화면에서만, 보고 있는 날짜
  const printDate = () => (ui.view === '오늘' ? ui.day : null);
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
  const titleHead = (title, count) => h('div.hd', {},
    h('div', {}, h('h1', {}, title), h('p', {}, `남은 일 ${count}건`)), h('div.r', {}, gear()));

  function selectDay(date) {
    ui.day = date;
    ui.selected = null;
    ui.moreEvents = false;
    render();
  }
  const weekBox = createWeekBox({
    today: () => today,
    selected: () => ui.day,
    select: selectDay,
    onIdle: () => { if (waiting) { waiting = false; refresh(); } },
  });
  function weekStrip(items) {
    const lists = { events: events(), memos: store.memos() };
    return weekBox.render((date) => {
      const { real, plan } = onDay(items, date, today);
      const open = real.filter((t) => !t.done && dueOf(t) === date);
      const late = date < today && open.length > 0;
      const has = open.length > 0 || plan.some((t) => !NEAR_DAILY(t)) || memosOn(lists.memos, date).length > 0;
      const { marks, count } = marksFor(items, date, lists);
      return {
        late, has, marks, holiday: isHoliday(date), name: holidayName(date) ? holidayShort(date) : '',
        label: `${dayTitle(date)}${late ? ', 지난 마감 있음' : has ? ', 할 일 있음' : ''}`,
        openLabel: `${dayTitle(date)}, 할 일 ${count}건, 일정 ${eventsOn(lists.events, date).length}건, 메모 ${memosOn(lists.memos, date).length}건`,
        peek: () => peekFor(items, date, lists),
      };
    });
  }
  // PC: 펼친 동안만 머리글에 이전·다음 달
  const monthButton = (key, name, label, k) => desktop.matches && h('button.ib.cal-nav', {
    type: 'button', 'data-k': key, 'aria-label': label, hidden: !weekBox.isOpen(), onclick: () => weekBox.step(k),
  }, icon(name));

  function todayScreen(items, state) {
    const { y, m, d } = parts(ui.day);
    const holiday = holidayName(ui.day);
    const header = [
      h('div.hd', {}, h('span.num', {}, String(d)),
        h('div', {}, h('h2', {}, `${dayName(ui.day)}요일`), h('p', {}, `${y}년 ${m}월${holiday ? `, ${holiday}` : ''}`)),
        h('div.r', {}, ui.day !== today && h('button.tbtn', { type: 'button', 'data-k': 'to-today', onclick: () => selectDay(today) }, '오늘로'), monthButton('cal-prev', 'prev', '이전 달', -1), monthButton('cal-next', 'next', '다음 달', 1), printButton(ui.day), gear())),
      weekStrip(items),
      statusLine(state),
      staleBand(),
    ];
    const list = eventsOn(events(), ui.day);
    const shown = ui.moreEvents ? list : list.slice(0, 3);
    const updated = calendarBox().doc?.updatedAt;
    const eventGroup = list.length > 0 && [
      h('h3', {}, h('span', {}, ui.day === today ? '오늘 일정' : '일정'), updated && h('span', {}, `갱신 ${clock(updated)}`)),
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

  // 달력 미리보기(PC 마우스 올리기, 폰 길게 누르기): 그날 요약만. 전체는 날짜를 누르면 아래 목록에.
  function peekFor(items, date, lists) {
    const { real, plan } = onDay(items, date, today);
    const open = real.filter((t) => !t.done && dueOf(t) === date);
    const planned = plan.filter((t) => !NEAR_DAILY(t));
    const evs = eventsOn(lists.events, date);
    const memos = memosOn(lists.memos, date);
    const done = real.filter((t) => t.done).length;
    const late = date < today;
    const rows = [
      ...evs.map((e) => ({ mark: 'g', time: eventTime(e), text: eventTitle(e) })),
      ...open.map((t) => ({ mark: late ? 'x' : t.area === 'life' ? 'f' : 'w', text: String(t.title ?? ''), sub: t.client || '' })),
      ...planned.map((t) => ({ mark: 'p', text: String(t.title ?? ''), sub: '반복 예정' })),
      ...memos.map((m) => ({ mark: 'sq', text: titleOf(m) })),
    ];
    const counts = [
      open.length + planned.length && `할 일 ${open.length + planned.length}`,
      done && `완료 ${done}`,
      evs.length && `일정 ${evs.length}`,
      memos.length && `메모 ${memos.length}`,
    ].filter(Boolean).join(' · ');
    return { title: dayTitle(date), counts, rows };
  }

  // 넓은 PC 화면의 좌우 칸(design: 왼쪽 기념일·습관, 오른쪽 타임라인·이번 주)
  let panelsApi = null;
  const panels = () => (panelsApi ??= createPanels({
    store, share: (patch) => share(patch), today: () => today, render, openSettings: (part) => openSettings(part),
    openItem: (id) => { flushDetail(); ui.selected = id; ui.detailMessages = []; ui.detailSavedAt = 0; ui.detailOpen = new Set(); render(); },
  }));
  const panelCtx = (items) => ({ date: ui.view === '오늘' ? ui.day : today, items, memos: store.memos(), events: events() });
  function railPanel(items) {
    const el = $('rail');
    if (!el) return;
    if (!wide.matches || ui.view === '메모') return replace(el);
    const zone = panels().renderZone('right', panelCtx(items));
    $('app').classList.toggle('norail', !zone.querySelector('[data-pn]'));
    replace(el, zone);
  }

  function sideMenu(items) {
    const open = alive(items).filter((t) => !t.done);
    const { counts } = todayView(items, today);
    const button = (name, label, count, view, client = null) => h('button', {
      type: 'button', 'data-k': `s-${view}-${client ?? ''}`,
      'aria-current': ui.view === view && ui.client === client ? 'page' : undefined,
      onclick: () => go(view, client, true),
    }, name && icon(name), h('span', {}, label), h('span.n', {}, String(count)));
    const clients = activeClients(items, ui.client);
    return [
      button('today', '오늘', counts.late + counts.open, '오늘'),
      button('work', '업무', open.filter((t) => t.area !== 'life').length, '업무'),
      // 거래처는 '업무'를 누르면 그 아래 하위 메뉴로 펼친다
      ui.view === '업무' && clients.length > 0 && h('div.subm', {},
        clients.map((c) => button(null, c, open.filter((t) => t.area === 'work' && t.client === c).length, '업무', c))),
      button('life', '생활', open.filter((t) => t.area === 'life').length, '생활'),
      button('note', '메모', aliveMemos(store.memos()).length, '메모'),
      wide.matches && ui.view !== '메모' && panels().renderZone('left', panelCtx(items)),
      h('button.end', { type: 'button', 'data-k': 's-set', onclick: openSettings }, icon('gear'), h('span', {}, '설정')),
    ];
  }

  const sourceMemo = (memoId) => {
    const m = memoId && store.getMemo(memoId);
    return m && !m.deleted && field('원래 메모', h('button.link', { type: 'button', 'data-k': 'src-memo', onclick: () => openMemo(m.id) },
      icon('note'), h('span', {}, titleOf(m)), icon('next')));
  };

  // PC 상세: 그림자 있는 떠 있는 창. 항목을 누르면 그 자리에서 고치고 바로 저장한다(저장 버튼 없음).
  let detailTimer = null;
  let detailSave = null;
  function patchSelected(patch) {
    const item = store.get(ui.selected);
    if (!item || item.deleted) return;
    if ('title' in patch && !String(patch.title).trim()) return; // 제목을 다 지운 동안은 저장하지 않는다
    save(editItem(item, patch));
    ui.detailSavedAt = Date.now();
    render();
  }
  // 글자 칸은 잠깐 멈추면 저장(한글 조합 중에는 기다린다), 칸을 떠나면 바로 저장
  function typed(key, value) {
    clearTimeout(detailTimer);
    detailSave = () => { detailSave = null; patchSelected({ [key]: value }); };
    detailTimer = setTimeout(() => { if (composing) return typed(key, value); detailSave?.(); }, 700);
  }
  const flushDetail = () => { clearTimeout(detailTimer); detailSave?.(); };
  function scheduleSelected(patch) {
    const item = store.get(ui.selected);
    if (!item) return;
    const next = { ...patch };
    const due = 'due' in next ? next.due : dueOf(item);
    const repeat = 'repeat' in next ? next.repeat : (isRepeating(item) ? item.repeat : 'none');
    if (repeat !== 'none' && !due) next.due = today;
    if ('due' in next && !next.due) next.repeat = 'none';
    if (repeat === 'weekly' && !next.weekdays && !weekdayList(item).length) next.weekdays = [weekday(next.due || due || today)];
    if ('due' in next || 'weekdays' in next) next.repeat = next.repeat ?? repeat;
    patchSelected(next);
  }

  function detailPanel(items) {
    const element = $('detail');
    const item = alive(items).find((t) => t.id === ui.selected);
    element.classList.toggle('open', !!item && ui.view !== '메모');
    if (ui.view === '메모' || !item) return replace(element);
    const discard = (att) => detailDiscard(item.id, att);
    const text = (key, tag, props) => h(tag, {
      ...props, 'data-k': `d-${key}`, value: String(item[key] ?? ''), 'aria-label': props.label,
      oninput: (e) => typed(key, e.target.value),
      onchange: flushDetail,
      onkeydown: (e) => { if (tag.startsWith('input') && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.target.blur(); },
    });
    const due = dueOf(item) ?? '';
    const repeat = isRepeating(item) ? item.repeat : 'none';
    const days = weekdayList(item).length ? weekdayList(item) : [weekday(due || today)];
    const quick = [['오늘', today], ['내일', addDays(today, 1)], ['다음 주', addDays(today, 7 - ((weekday(today) + 6) % 7))]];
    const custom = !!due && !quick.some(([, v]) => v === due);
    const clients = clientList();
    const toggleDay = (w) => () => {
      const on = days.includes(w);
      if (on && days.length === 1) return;
      scheduleSelected({ repeat: 'weekly', weekdays: (on ? days.filter((x) => x !== w) : [...days, w]).sort((a, b) => a - b) });
    };
    const { text: dd, n } = dday(item, today);
    replace(element,
      h('div.dh', {},
        text('title', 'input.dt-title', { type: 'text', label: '제목', placeholder: '무엇을 할까요' }),
        h('button.ib.dx', { type: 'button', 'data-k': 'd-close', 'aria-label': '닫기', onclick: () => { flushDetail(); ui.selected = null; render(); } }, icon('x'))),
      h('div.dsub', {}, dd && h(`span.dd${n < 0 ? '.late' : n === 0 ? '.now' : n <= 3 ? '.near' : ''}`, {}, dd),
        item.done && h('span', {}, '완료'), h('span.saved', {}, ui.detailSavedAt ? `자동 저장됨 ${clock(ui.detailSavedAt)}` : '누르면 바로 고칠 수 있어요')),
      sourceMemo(item.memoId),
      fold('area', '구분', item.area === 'life' ? '생활' : '업무', () => field('구분', h('div.opts', {}, [['work', '업무'], ['life', '생활']].map(([v, label]) =>
        toggleButton(`da-${v}`, label, (item.area === 'life' ? 'life' : 'work') === v, () => patchSelected({ area: v })))))),
      item.area !== 'life' && fold('client', '거래처', String(item.client || '') || '없음', () => field('거래처',
        text('client', 'input.in', { type: 'text', label: '거래처', placeholder: '비워도 됩니다', list: 'd-clients' }),
        h('datalist', { id: 'd-clients' }, clients.map((c) => h('option', { value: c }))))),
      field('마감', h('div.opts', {},
        toggleButton('dq-none', '없음', !due, () => scheduleSelected({ due: '', repeat: 'none' })),
        quick.map(([label, v]) => toggleButton(`dq-${label}`, label, due === v, () => scheduleSelected({ due: v }))),
        h(`span.pick${custom ? '.on' : ''}`, {}, custom ? longDate(due) : '날짜 선택',
          h('input', {
            type: 'date', 'data-k': 'd-due', value: due, 'aria-label': '날짜 직접 선택',
            onclick: (e) => { try { e.target.showPicker?.(); } catch { /* 지원하지 않는 브라우저 */ } },
            onchange: (e) => scheduleSelected(e.target.value ? { due: e.target.value } : { due: '', repeat: 'none' }),
          })),
        due && h(`span.pick${item.time ? '.on' : ''}`, {}, item.time || '시간',
          h('input', {
            type: 'time', 'data-k': 'd-time', value: item.time || '', 'aria-label': '시간 (타임라인에 놓여요)',
            onclick: (e) => { try { e.target.showPicker?.(); } catch { /* 지원하지 않는 브라우저 */ } },
            onchange: (e) => patchSelected({ time: e.target.value || undefined }),
          })))),
      fold('repeat', '반복', repeatText(item) || '없음', () => field('반복',
        h('div.opts', {}, REPEAT_CHIPS.map(([v, label]) => toggleButton(`dr-${v}`, label, repeat === v, () => scheduleSelected({ repeat: v })))),
        repeat === 'weekly' && h('div.days', {}, [...DAYS].map((d, w) => toggleButton(`dw-${w}`, d, days.includes(w), toggleDay(w)))))),
      field('메모', text('note', 'textarea.in', { label: '메모', placeholder: '메모를 적으세요' })),
      fold('att', '첨부', liveAttachments(item).length ? `${liveAttachments(item).length}개` : '없음', () => h('div.f-row', {}, attach.area({ list: liveAttachments(item), pc: true, messages: ui.detailMessages, onAdd: (list) => detailAdd(item.id, list), onRemove: discard, onDiscard: discard }))),
      h('button.del', { type: 'button', 'data-k': 'p-del', onclick: () => remove(item.id) }, '할 일 삭제'));
  }
  // 상세 창에서 자주 안 쓰는 항목은 한 줄로 접어 두고, 누르면 펼친다. 다시 누르면 접히고, 창을 닫아도 접힌다
  function fold(key, label, summary, body) {
    if (ui.detailOpen?.has(key)) {
      // 펼친 항목은 이름 줄을 다시 누르면 접힌다
      const el = body();
      const close = h('button.fold-x', { type: 'button', 'data-k': `fold-${key}`, 'aria-expanded': 'true',
        onclick: () => { ui.detailOpen.delete(key); render(); } }, h('span', {}, label), icon('next'));
      const name = el.querySelector(':scope > label');
      if (name) name.replaceWith(close); else el.prepend(close);
      return el;
    }
    return h('button.fold', { type: 'button', 'data-k': `fold-${key}`, 'aria-expanded': 'false',
      onclick: () => { (ui.detailOpen ??= new Set()).add(key); render(); } },
    h('span', {}, label), h('b', {}, summary), icon('next'));
  }

  function renderMain() {
    // 다시 그리면 잠깐 멈춰 둔 것은 모두 반영된다.
    clearTimeout(holdTimer);
    holdTimer = null;
    held.clear();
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
    const screen = { 오늘: todayScreen, 업무: workScreen, 생활: lifeScreen, 메모: memo.screen }[ui.view];
    replace($('main'), screen(items, state));
    replace($('side'), desktop.matches ? sideMenu(items) : []);
    if (desktop.matches) detailPanel(items); else replace($('detail'));
    railPanel(items);
    memo.renderEditor();
    replace($('nav'), TABS.map(([name, label]) => h('button', {
      type: 'button', 'data-k': `n-${label}`, 'aria-current': ui.view === label ? 'page' : undefined, onclick: () => go(label, null, true),
    }, icon(name), h('span', {}, label))));
    // + 버튼은 한 번만 만든다(스크롤 중 숨긴 상태를 유지).
    $('fab').hidden = ui.view === '메모' && ui.trash;
    if (!$('fab').firstElementChild) $('fab').append(h('button.fab', { type: 'button', 'data-k': 'plus', onclick: plus }, icon('plus')));
    $('fab').firstElementChild.setAttribute('aria-label', ui.view === '메모' ? '새 메모' : '할 일 추가');
    back.sync();
  }
  function plus() {
    ui.trash = false;
    if (ui.view !== '메모') return openAdd();
    memo.create({ client: ui.memoClient && ui.memoClient !== NO_CLIENT ? ui.memoClient : '' });
  }

  /* ---------- 시트 ---------- */
  function sheet() {
    const f = ui.sheet;
    const memoKind = f.kind === 'memo';
    const editing = !!f.id && !memoKind;   // 있는 할 일: 고치면 바로 저장, 저장 버튼 없음
    const close = editing ? closeEdit : () => { ui.sheet = null; render(); };
    const input = (key, tag, props) => h(tag, {
      ...props, 'data-k': `f-${key}`, value: f[key], 'aria-label': props.label,
      oninput: (e) => { f[key] = e.target.value; f.touched = true; autoSave(f); },
    });
    const options = (...children) => h('div.opts', {}, children);
    const title = input('title', 'input.title-in', {
      type: 'text', label: '제목', placeholder: memoKind ? '메모 제목' : '무엇을 할까요',
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { if (editing) e.target.blur(); else submit(); } },
    });
    const clients = clientList();
    const client = (memoKind || f.area === 'work') && field('거래처',
      input('client', 'input.in', { type: 'text', label: '거래처', placeholder: memoKind ? '거래처 (비워도 됩니다)' : '비워도 됩니다' }),
      !f.id && clients.length > 0 && options(clients.map((c) => toggleButton(`fc-${c}`, c, f.client === c, () => setForm({ client: c })))));
    const quick = memoKind ? [['오늘', today]] : [['오늘', today], ['내일', addDays(today, 1)], ['다음 주', addDays(today, 7 - ((weekday(today) + 6) % 7))]];
    const custom = !!f.due && !quick.some(([, value]) => value === f.due);
    const none = toggleButton('q-none', '없음', !f.due, () => setForm({ due: '', repeat: 'none' }));
    const due = field(memoKind ? '날짜' : '마감', options(
      !memoKind && none,
      quick.map(([label, value]) => toggleButton(`q-${label}`, label, f.due === value, () => setForm({ due: value }))),
      h(`span.pick${custom ? '.on' : ''}`, {}, custom ? monthDay(f.due) : '날짜 선택',
        h('input', {
          type: 'date', 'data-k': 'f-due', value: f.due, 'aria-label': '날짜 직접 선택',
          onclick: (e) => { try { e.target.showPicker?.(); } catch { /* 지원하지 않는 브라우저 */ } },
          onchange: (e) => setForm(e.target.value ? { due: e.target.value } : { due: '', repeat: 'none' }),
        })),
      memoKind && none));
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
    const name = f.id ? '할 일' : memoKind ? '새 메모' : '새 할 일';
    const head = editing
      ? h('div.sh', {}, h('span.saved', {}, f.savedAt ? `자동 저장됨 ${clock(f.savedAt)}` : '고치면 바로 저장돼요'), h('b', {}, name),
        h('button.tbtn', { type: 'button', 'data-k': 'f-done', onclick: close }, '닫기'))
      : h('div.sh', {}, h('button.tbtn', { type: 'button', 'data-k': 'f-cancel', onclick: close }, '취소'), seg || h('b', {}, name),
        h('button.tbtn', { type: 'button', 'data-k': 'f-save', onclick: submit }, '저장'));
    return h('div.shade', { onclick: (e) => { if (e.target === e.currentTarget && (editing || !f.touched)) close(); } },
      h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': name },
        head,
        h('div.body', {}, content)));
  }

  /* ---------- 거래처 이름 바꾸기·합치기 (design/MEMO2.md E) ---------- */
  const clientRows = () => clientCounts(store.items(), store.memos());
  function openRename(from) {
    memo.flush();
    ui.rename = { from, to: '' };
    ui.sheet = null;
    renderLayer();
  }
  const closeRename = () => { ui.rename = null; renderLayer(); };
  // 할 일 문서와 메모 문서를 각각 한 번에 쓴다. 메모를 못 쓰면 할 일도 되돌린다.
  function writeClients(items, memos) {
    const before = store.load();
    store.putAll(items);
    try {
      store.putMemos(memos);
    } catch (error) {
      if (items.length) store.save(before);
      throw error;
    }
    sync.schedule();
  }
  const moveClient = (from, to) => {
    if (ui.memoClient === from) ui.memoClient = to;
    if (ui.filter === from) ui.filter = to;
    if (ui.client === from) ui.client = to;
  };
  const applyRename = guard(() => {
    const { from } = ui.rename;
    const to = ui.rename.to.trim();
    if (!to || to === from) return;
    memo.flush();
    const oldItems = store.items();
    const oldMemos = store.memos();
    const items = renameClient(oldItems, from, to);
    const memos = renameClient(oldMemos, from, to);
    writeClients(items, memos);
    moveClient(from, to);
    ui.rename = null;
    render();
    // 바꾼 것만, 지금도 새 이름이면 옛 이름으로
    const restore = (changed, was, now) => changed.flatMap((r) => {
      const current = now.find((x) => x.id === r.id);
      if (!current || current.deleted || String(current.client ?? '').trim() !== to) return [];
      return [{ ...current, client: was.find((x) => x.id === r.id).client, updatedAt: stampAfter(current, Date.now()) }];
    });
    toast('거래처 이름을 바꿨어요', guard(() => {
      memo.flush();
      writeClients(restore(items, oldItems, store.items()), restore(memos, oldMemos, store.memos()));
      moveClient(to, from);
      toast('되돌렸습니다');
      render();
    }));
  });
  // 받침이 있으면 '으로'(ㄹ 제외), 없으면 '로'
  const ro = (word) => {
    const code = word.charCodeAt(word.length - 1) - 0xac00;
    if (code >= 0 && code <= 11171) return code % 28 && code % 28 !== 8 ? '으로' : '로';
    return /[036]$/.test(word) ? '으로' : '로';
  };
  function renameSheet() {
    const r = ui.rename;
    const all = clientRows();
    const mine = all.find((c) => c.name === r.from) ?? { tasks: 0, memos: 0 };
    const note = h('div.help', { role: 'status' });
    const ok = h('button.tbtn', { type: 'button', 'data-k': 'rn-ok', onclick: applyRename }, '바꾸기');
    const paint = () => {
      const to = r.to.trim();
      const same = !to || to === r.from;
      ok.disabled = same;
      note.textContent = same ? `할 일 ${mine.tasks}개, 메모 ${mine.memos}개에 쓰인 이름이에요.`
        : `할 일 ${mine.tasks}개, 메모 ${mine.memos}개를 "${to}"${ro(to)} 바꿉니다.${all.some((c) => c.name === to) ? ' 이미 있는 이름이라 하나로 합쳐집니다.' : ''}`;
    };
    paint();
    return h('div.shade', { onclick: (e) => { if (e.target === e.currentTarget && !r.to) closeRename(); } },
      h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '거래처 이름 바꾸기' },
        h('div.sh', {}, h('button.tbtn', { type: 'button', 'data-k': 'rn-cancel', onclick: closeRename }, '취소'), h('b', {}, '거래처 이름 바꾸기'), ok),
        h('div.body', {},
          field('지금 이름', h('div.in', {}, r.from)),
          field('새 이름', h('input.in', {
            type: 'text', 'data-k': 'rn-to', 'aria-label': '새 이름', placeholder: '새 이름', value: r.to,
            oninput: (e) => { r.to = e.target.value; paint(); },
          }), h('div.opts', {}, all.filter((c) => c.name !== r.from).map((c) => toggleButton(`rn-${c.name}`, c.name, r.to === c.name, () => { r.to = c.name; renderLayer(); })))),
          note)));
  }
  function clientField() {
    const all = clientRows();
    return all.length > 0 && field('거래처 이름 관리', all.map((c) => h('button.crow', { type: 'button', 'data-k': `cl-${c.name}`, onclick: () => openRename(c.name) },
      h('span', {}, c.name), h('small', {}, `할 일 ${c.tasks}, 메모 ${c.memos}`))));
  }

  /* ---------- 설정 ---------- */
  function openSettings(part) {
    const cfg = store.config();
    memo.flush();
    ui.sheet = null;
    ui.rename = null;
    ui.settings = { token: '', path: cfg.path, device: cfg.device, result: null };
    ui.toast = null;
    renderToast();
    renderLayer();
    // 패널의 톱니에서 왔으면 그 항목으로 바로 내린다
    if (typeof part === 'string') requestAnimationFrame(() => $('layer').querySelector(`[data-set="${part}"]`)?.scrollIntoView({ block: 'start' }));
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
  const saveToken = guard(async () => {
    const token = ui.settings.token.trim();
    if (!isValidToken(token)) return result('토큰 형식을 확인해 주세요', true);
    // 구글에 맞춰 두던 기기면 사진·설정까지 새 저장소에 올라가게 한다.
    const fromGoogle = store.config().provider !== 'github' && !!store.googleEmail();
    store.setSetting('token', token);
    store.setGoogle(null);
    if (fromGoogle) await markAllForUpload({ store, blobs }); else store.forgetRemote();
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
      return field(label, h('div.cap', {}, '아직 일정 파일이 없어요. PC에서 설치 안내(gcal 폴더의 README)대로 Apps Script를 설치하면 오늘 화면에 일정이 보여요. 일정은 고치지 않아요.'), refreshButton('새로고침'));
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

  /* ---------- 메모 백업 ---------- */
  const backupNote = (text, bad = false) => { if (ui.settings) { ui.settings.backup = { text, bad }; renderLayer(); } };
  const exportBackup = guard(async () => {
    const data = makeBackup(store.memos());
    await files.saveFile(backupName(localDate()), new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    store.setSetting('backupAt', String(data.exportedAt));
    backupNote(`메모 ${data.memos.length}건으로 백업 파일을 만들었어요`);
  });
  const importBackup = guard(async (file) => {
    if (file.size > BACKUP_MAX) return backupNote('백업 파일이 너무 커요', true);
    let backup;
    try { backup = readBackup(await file.text()); } catch (error) { return backupNote(error.message, true); }
    if (store.config().token && navigator.onLine) await sync.sync(); // 다른 기기의 메모·휴지통을 먼저 받는다
    const plan = () => planImport(store.memos(), backup, { dataPath: store.config().path, removed: store.box('files').removed });
    const { add, trashed, kept } = plan();
    if (!add.length) return backupNote(`더할 메모가 없습니다 (이미 있음 ${kept}건, 휴지통 ${trashed}건)`);
    const when = backup.exportedAt ? `${localDate(new Date(backup.exportedAt))} 백업, ` : '';
    attach.confirm('백업을 가져올까요?', [`${when}메모 ${backup.memos.length}건`, `없는 메모 ${add.length}건을 더합니다.`,
      `휴지통에 있는 ${trashed}건과 이미 있는 ${kept}건은 그대로 둡니다.`], `${add.length}건 가져오기`, guard(() => {
      const list = plan().add;
      store.putMemos(list);
      sync.schedule();
      render();
      backupNote(`메모 ${list.length}건을 가져왔어요`);
    }));
  });
  const backupInput = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true, 'data-k': 'backup-input',
    onchange: (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) importBackup(file); },
  });
  document.body.append(backupInput);
  function backupField() {
    const last = store.backupAt();
    const note = ui.settings.backup;
    return field('메모 백업',
      h('div.cap', {}, `메모 ${aliveMemos(store.memos()).length}건의 글을 파일 하나로 저장합니다. 사진·파일 원본과 휴지통은 빠집니다.`),
      h('div.two', {},
        h('button.btn.fill', { type: 'button', 'data-k': 'b-save', onclick: exportBackup }, '백업 파일 저장'),
        h('button.btn', { type: 'button', 'data-k': 'b-load', onclick: () => backupInput.click() }, '백업 가져오기')),
      note && h(`div.mt.res${note.bad ? '.bad' : ''}`, { role: 'status' }, note.text),
      last > 0 && h('div.mt', {}, `마지막 백업: ${stampText(last, today)} (이 기기)`),
      h('div.cap', {}, '백업 파일에는 거래처 상담 내용이 그대로 들어 있습니다. 남에게 보내지 마세요. 토큰은 들어가지 않습니다.'));
  }
  // 토큰이 없으면 여기서 30일 지난 휴지통을 비운다. 있으면 원격을 받은 뒤 sync/extras.js가 한다.
  const expireLocal = guard(() => {
    if (store.config().token) return;
    store.putMemos(expiredTrash(store.memos(), Date.now()).map((m) => wipeMemo(m)));
  });

  /* ---------- 테마 변경 ---------- */
  const closeThemer = () => {
    themer.close();
    render();
    $('layer').querySelector('[data-k="set-theme"]')?.focus({ preventScroll: true });
  };
  const themer = createThemePicker({
    root: $('themer'),
    onCancel: () => closeThemer(),
    onApply: guard((value) => { globalThis.todoTheme.write(value); closeThemer(); }),
  });
  const openThemer = () => { themer.open(); back.sync(); };
  function themeRow() {
    const { THEMES, MODES, read } = globalThis.todoTheme;
    const now = read();
    const nameOf = (list, key) => list.find(([k]) => k === key)[1];
    const dot = h('i', { 'data-theme': now.theme });
    dot.toggleAttribute('data-dark', document.documentElement.hasAttribute('data-dark'));
    return h('div.f-row', {}, h('button.themerow', { type: 'button', 'data-k': 'set-theme', onclick: openThemer },
      h('span', {}, '테마 변경'), dot, h('span.cap', {}, `${nameOf(THEMES, now.theme)}, ${nameOf(MODES, now.mode)}`), icon('next')));
  }

  const unlink = guard(() => {
    disconnectGoogle(store);
    result('연결을 끊었어요. 이 기기의 내용은 그대로예요');
    sync.sync();
  });
  function syncField(linked, lastSync) {
    const s = ui.settings;
    if (!linked) {
      return field('동기화',
        h('div.cap', {}, '폰과 PC에서 같은 내용을 쓰려면 연결해 주세요. 내 구글 드라이브에만 저장돼요.'),
        h('button.btn.fill.wide', { type: 'button', 'data-k': 'gg-in', onclick: () => signIn(store) }, '구글로 로그인'),
        s.result && h(`div.mt.res${s.result.bad ? '.bad' : ''}`, { role: 'status' }, s.result.text),
        h('a.mt', { href: './privacy.html' }, '개인정보 안내'),
        h('button.tbtn', { type: 'button', 'data-k': 'gg-token', 'aria-expanded': String(!!s.showToken), onclick: () => { s.showToken = !s.showToken; renderLayer(); } }, 'GitHub 토큰으로 연결 (직접 설정하는 분)'));
    }
    const expired = sync.status().kind === 'auth';
    return field(expired ? '동기화, 구글 연결이 끊겼어요' : '동기화, 구글 연결됨',
      h('div', {}, store.googleEmail()),
      lastSync > 0 && h('div.mt', {}, `마지막 동기화 ${clock(lastSync)}`),
      h('div.two', {},
        h('button.btn.fill', { type: 'button', 'data-k': 'gg-sync', onclick: () => (expired ? signIn(store) : sync.sync()) }, expired ? '다시 연결' : '지금 동기화'),
        h('button.btn', { type: 'button', 'data-k': 'gg-out', onclick: unlink }, '연결 끊기')),
      h('div.mt', {}, '연결을 끊어도 이 기기의 내용은 남아요.'),
      h('a.mt', { href: './privacy.html' }, '개인정보 안내'));
  }

  function settings() {
    const s = ui.settings;
    const { provider } = store.config();
    const saved = provider === 'github';
    const linked = provider === 'google';
    // 토큰 칸: 토큰을 쓰는 기기는 늘, 처음인 기기는 펼쳤을 때만, 구글 연결 중에는 숨긴다.
    const showToken = !googleOn() || saved || (!linked && s.showToken);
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
          themeRow(),
          startViewField(),
          h('div.f-row', {}, h(`button.sw${store.quoteOn() ? '.on' : ''}.first`, {
            type: 'button', role: 'switch', 'aria-checked': String(store.quoteOn()), 'data-k': 'set-quote', onclick: () => share({ quote: !store.quoteOn() }),
          }, h('span', {}, '오늘의 한마디'), h('i'))),
          field('좌우 칸', h('div.cap', {}, 'PC 넓은 화면의 왼쪽·오른쪽 패널. 패널 제목 옆 X로 끄고, 여기서 다시 켜요. 제목을 끌면 자리를 옮겨요.'), panels().switches()),
          h('div.f-row', { 'data-set': 'clock' }, h('label', {}, '시계 모양'), panels().clockSettings()),
          h('div.f-row', { 'data-set': 'wx' }, h('label', {}, '날씨 지역'), panels().wxSettings(() => renderLayer())),
          !linked && saved && googleField(),
          !linked && !saved && !googleOn() && googleField(),
          clientField(),
          googleOn() && !saved && syncField(linked, lastSync),
          showToken && field(saved ? 'GitHub 토큰, 저장됨' : 'GitHub 토큰',
            input('token', { type: 'password', label: 'GitHub 토큰', placeholder: saved ? '새 토큰으로 바꿀 때만 입력' : '토큰 붙여넣기' }),
            h('div.two', {},
              h('button.btn.fill', { type: 'button', 'data-k': 's-save', onclick: saveToken }, '토큰 저장'),
              h('button.btn', { type: 'button', 'data-k': 's-check', onclick: checkConnection }, '연결 확인')),
            s.result && h(`div.mt.res${s.result.bad ? '.bad' : ''}`, { role: 'status' }, s.result.text),
            saved && lastSync > 0 && h('div.mt', {}, `마지막 동기화 ${clock(lastSync)}`)),
          showToken && field('파일 경로', input('path', { type: 'text', label: '파일 경로' }), h('div.mt', {}, `시험할 때는 todos-test.json (메모는 ${companion('todos-test.json', 'memos')})`)),
          field('기기 이름', input('device', { type: 'text', label: '기기 이름', placeholder: '폰, PC' })),
          h('div.pad', {}, h('button.btn.fill.wide', { type: 'button', 'data-k': 's-apply', onclick: saveSettings }, '설정 저장')),
          backupField(),
          showToken && h('div.help', {}, h('b', {}, '토큰 발급 방법'),
            h('ol', {}, ['GitHub → Settings → Developer settings', 'Fine-grained tokens → Generate', 'Resource owner: jeju-cj',
              'Only select repositories: todo-data', 'Contents: Read and write'].map((x) => h('li', {}, x))),
            '토큰은 이 기기에만 저장됩니다. 채팅이나 파일로 보내지 마세요.'),
          showToken && h('button.del', { type: 'button', 'data-k': 's-clear', disabled: !saved, onclick: clearToken }, '토큰 지우기'))));
  }

  function renderLayer() {
    const layer = $('layer');
    const scroller = () => layer.querySelector('.body');
    const top = scroller()?.scrollTop ?? 0;
    const kind = ui.rename ? 'rename' : ui.settings ? 'settings' : ui.sheet ? 'sheet' : null;
    if (!kind && shownLayer) motion.closeSheet(layer.firstElementChild);
    replace(layer, ui.rename ? renameSheet() : ui.settings ? settings() : ui.sheet ? sheet() : null);
    if (scroller()) scroller().scrollTop = top;
    if (kind && !shownLayer) openedAt = performance.now();
    const elapsed = performance.now() - openedAt;
    if (kind && elapsed < 420) motion.openSheet(layer.firstElementChild, shownLayer ? elapsed : 0);
    shownLayer = kind;
    back.sync();
  }
  function renderToast() {
    const t = ui.toast;
    if (!t) return motion.leaveToast($('toast'));
    const fresh = !$('toast').querySelector('.toast:not(.leaving)');
    replace($('toast'), h('div.toast', {}, h('span', {}, t.message),
      t.undo && h('button.tbtn', { type: 'button', onclick: t.undo }, '되돌리기')));
    if (fresh) motion.enterToast($('toast').firstElementChild);
  }
  function render() {
    if (composing) { waiting = true; return; } // 한글 조합 중에는 다시 그리지 않는다
    renderMain();
    renderLayer();
  }
  // 동기화로 바뀐 내용은 목록만 다시 그린다(입력 중인 시트는 건드리지 않는다).
  function refresh() {
    // 끄는 중이거나 줄을 옮기기 전에 다시 그리면 끊긴다.
    if (composing || weekBox.busy() || motion.dragging() || holdTimer !== null) { waiting = true; return; }
    renderMain();
    if (ui.settings && !ui.rename) renderLayer();
  }

  /* ---------- 뒤로 가기 ---------- */
  // 위에 뜬 화면, 아래 것부터
  const layers = () => [
    ui.view === '메모' && ui.query !== null && 'search',
    ui.view === '메모' && ui.trash && 'trash',
    desktop.matches && ui.view !== '메모' && alive(store.items()).some((t) => t.id === ui.selected) && 'detail',
    !wide.matches && memo.isOpen() && 'editor',
    memo.viewing() && 'version',
    ui.settings && 'settings',
    themer.isOpen() && 'themer',
    ui.rename && 'rename',
    ui.sheet && 'sheet',
    attach.isOpen() && 'over',
  ].filter(Boolean);
  function closeTop() {
    // 한글 조합 중이면 먼저 끝내야 닫힌 화면이 다시 그려진다.
    if (document.activeElement?.matches('input, textarea')) document.activeElement.blur();
    const top = layers().at(-1);
    if (top === 'over') return attach.close();
    if (top === 'version') return memo.closeVersion();
    if (top === 'editor') return memo.close();
    if (top === 'themer') return closeThemer();
    if (top === 'rename') ui.rename = null;
    else if (top === 'sheet') { if (ui.sheet?.id && ui.sheet.kind === 'task') return closeEdit(); ui.sheet = null; }
    else if (top === 'settings') ui.settings = null;
    else if (top === 'detail') { flushDetail(); ui.selected = null; }
    else if (top === 'search') ui.query = null;
    else if (top === 'trash') ui.trash = false;
    else return;
    render();
  }
  const back = createBackStack({
    history,
    count: () => { try { return layers().length; } catch { return ui.settings ? 1 : 0; } },
    closeTop,
  });
  addEventListener('popstate', () => back.pop());

  // 끌어 닫기. 입력한 것이 있으면 저항만 준다.
  const idle = () => { if (waiting) { waiting = false; setTimeout(refresh); } };
  const layerDirty = () => {
    if (ui.rename) return !!ui.rename.to;
    const s = ui.settings;
    if (s) return !!s.token || s.path !== store.config().path || s.device !== store.config().device;
    return !!ui.sheet?.touched;
  };
  motion.dragSheet($('layer'), { dirty: layerDirty, close: closeTop, idle });
  motion.dragSheet($('over'), {
    dirty: () => [...$('over').querySelectorAll('input')].some((i) => i.value !== i.dataset.init),
    close: () => attach.close(),
    idle,
  });
  motion.swipeEditor($('editor'), { close: closeTop, idle });
  // iOS·일부 안드로이드는 touchstart를 듣는 곳이 있어야 :active가 보인다.
  addEventListener('touchstart', () => {}, { passive: true });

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
    const free = !ui.sheet && !ui.settings && !ui.rename && !attach.isOpen();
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
    // 안드로이드 앱의 뒤로 가기도 Escape로 들어온다.
    if (document.activeElement?.matches('input, textarea')) document.activeElement.blur();
    const top = layers().at(-1);
    // PC 넓은 화면의 메모 편집은 겹친 화면이 아니지만 Escape로 닫는다.
    if (memo.isOpen() && (!top || top === 'search' || top === 'trash')) return memo.close();
    if (top) return closeTop();
    ui.selected = null;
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
    if (!ui.sheet && !ui.rename && memo.pastePhotos(list)) return;
    addToOpen(list);
  });
  // Ctrl+P도 같은 모양으로 인쇄한다(오늘·날짜 화면).
  addEventListener('beforeprint', guard(() => {
    const open = !ui.sheet && !ui.settings && !ui.rename;
    if (open && memo.isOpen() && !memo.viewing()) return fillPrint(memo.printData());
    const date = open && printDate();
    fillPrint(date ? printData(date) : null);
  }));
  // 안드로이드 위젯에서 들어오는 신호
  addEventListener('todo:add', (e) => {
    e.preventDefault();
    if (ui.sheet || ui.settings || ui.rename) return;
    memo.close();
    openAdd();
  });
  addEventListener('todo:today', (e) => {
    e.preventDefault();
    if (!ui.sheet && !ui.settings && !ui.rename) go('오늘');
  });

  function tick() {
    const now = localDate();
    expireLocal();
    if (now === today) return;
    if (ui.day === today) ui.day = now;
    today = now;
    refresh();
  }
  // 뒤에 두었다가 다시 열면 첫 화면(오늘 날짜)부터. 쓰던 것이 있으면 그대로 둔다.
  let away = null;
  let pickedAt = 0;
  addEventListener('click', (e) => {
    if (e.target.type === 'file' || e.target.closest?.('[data-k^="fm-"]')) pickedAt = Date.now();
  }, true);
  const inUse = () => !!(ui.sheet || ui.settings || ui.rename || memo.isOpen() || attach.isOpen() || ui.query
    || document.activeElement?.matches('input, textarea'));
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      memo.flush();
      away = { at: Date.now(), day: today };
      tick();
    } else {
      tick();
      if (shouldReopen(away, { now: Date.now(), today, busy: inUse(), pickedAt })) go(store.startView());
      away = null;
    }
    sync.poll();
  });
  addEventListener('pagehide', () => memo.flush());
  addEventListener('online', () => { sync.sync(); refresh(); });
  addEventListener('offline', refresh);
  addEventListener('storage', refresh);
  wide.addEventListener('change', render);
  desktop.addEventListener('change', render);
  // 떠 있는 상세 창: 바깥(다른 할 일 말고)을 누르면 닫는다. 그 위에 다른 창이 떠 있으면 두지 않는다.
  addEventListener('pointerdown', (e) => {
    if (!desktop.matches || layers().at(-1) !== 'detail') return;
    const t = e.target;
    if (!(t instanceof Element) || t.closest('#detail')) return;
    if (t.closest('#main .row')) return; // 다른 할 일을 누르면 그 할 일로 바뀐다
    flushDetail();
    ui.selected = null;
    render();
  }, true);
  setInterval(() => { tick(); if (document.visibilityState === 'visible') sync.poll(); }, 30000);

  expireLocal();
  render();
  sync.sync();
  return { refresh, notify: toast, busy: () => !!(ui.sheet || ui.settings || ui.rename || memo.isOpen()) };
}
