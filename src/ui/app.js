// 화면. design/GUIDE.md(v2)와 v2_all.html을 따른다.
import { addDays, daysInMonth, isValidDate, localDate, makeDate, parts, weekday } from '../core/dates.js';
import { alive, clientNames, dueBuckets, dueOf, groupByClient, isLate, onDay, openFirst, todayView } from '../core/filters.js';
import { completeItem, createItem, editItem, removeItem, reopenItem, stampAfter } from '../core/items.js';
import { isRepeating, weekdayList } from '../core/recurrence.js';
import { DEFAULT_PATH, isValidPath, isValidToken } from '../storage/store.js';
import { pull } from '../sync/github.js';
import { h, icon, replace } from './dom.js';
import { clock, dayName, DAYS, dueLabel, longDate, monthDay, repeatText } from './format.js';

const TABS = [['today', '오늘'], ['work', '업무'], ['life', '생활'], ['cal', '캘린더']];
const PHRASES = { work: ['전화하기', '견적 보내기', '방문', '발주 확인'], life: ['장보기', '병원 예약', '공과금', '운동'] };
const REPEAT_CHIPS = [['none', '없음'], ['daily', '매일'], ['weekdays', '평일'], ['weekly', '매주'], ['monthly', '매월']];
const NO_CLIENT = '거래처 없음';
const NEAR_DAILY = (t) => t.repeat === 'daily' || t.repeat === 'weekdays';

export function startApp({ store, sync }) {
  const $ = (id) => document.getElementById(id);
  const wide = matchMedia('(min-width: 1100px)');
  const desktop = matchMedia('(min-width: 760px)');
  let today = localDate();
  const ui = {
    view: '오늘', day: today, client: null, filter: null, seg: '거래처별', date: today, month: today.slice(0, 7),
    selected: null, showDone: {}, sheet: null, settings: null, toast: null,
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
  const guard = (fn) => (...args) => {
    try { fn(...args); } catch (error) {
      if (!(error instanceof RangeError)) console.error(error);
      toast(error instanceof RangeError ? error.message : '기기에 저장하지 못했습니다');
    }
  };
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
    Object.assign(ui, { view, client, selected: null, day: today });
    render();
    $('main').scrollTop = 0;
    scrollTo(0, 0);
    $('fab').firstElementChild?.classList.remove('away');
  }

  /* ---------- 입력 시트 ---------- */
  function openAdd() {
    const due = ui.view === '캘린더' ? ui.date : ui.view === '오늘' ? ui.day : today;
    ui.sheet = {
      id: null, touched: false, daysTouched: false,
      area: ui.view === '생활' ? 'life' : 'work', title: '',
      client: ui.client ?? (ui.view === '업무' && ui.filter && ui.filter !== NO_CLIENT ? ui.filter : ''),
      due, repeat: 'none', weekdays: [weekday(due)], note: '',
    };
    renderLayer();
  }
  function openEdit(id) {
    const item = store.get(id);
    if (!item) return;
    const due = dueOf(item);
    const form = {
      id, touched: false, daysTouched: false, area: item.area === 'life' ? 'life' : 'work',
      title: String(item.title ?? ''), client: String(item.client ?? ''), due: due ?? '',
      repeat: isRepeating(item) ? item.repeat : 'none',
      weekdays: weekdayList(item).length ? weekdayList(item) : [weekday(due ?? today)],
      note: String(item.note ?? ''),
    };
    ui.sheet = { ...form, original: form };
    renderLayer();
  }
  function setForm(patch) {
    const f = ui.sheet;
    Object.assign(f, patch, { touched: true });
    if ('repeat' in patch && f.repeat !== 'none' && !f.due) f.due = today;
    if (('due' in patch || 'repeat' in patch) && !f.daysTouched && isValidDate(f.due)) f.weekdays = [weekday(f.due)];
    renderLayer();
  }
  // 시트를 연 뒤 바꾼 값만 저장해, 그 사이 다른 기기에서 바뀐 값을 덮지 않는다.
  const submit = guard(() => {
    const f = ui.sheet;
    const value = {
      area: f.area, title: f.title, client: f.client, due: f.due || null, repeat: f.repeat, note: f.note,
      weekdays: f.repeat === 'weekly' ? f.weekdays : undefined,
    };
    if (!f.id) {
      const item = createItem(value);
      save(item);
      ui.sheet = null;
      ui.selected = item.id;
      toast(`저장했습니다: ${item.title}`);
      return render();
    }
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
    if (Object.keys(patch).length) save(editItem(item, patch));
    ui.sheet = null;
    render();
  });

  /* ---------- 조각 ---------- */
  const toggleButton = (key, label, pressed, onclick) =>
    h('button', { type: 'button', 'aria-pressed': String(pressed), 'data-k': key, onclick }, label);

  // client: 거래처 이름 표시, date: 마감 표시(지난 마감은 항상 표시)
  function row(item, { client = true, date = false, plan = false } = {}) {
    const late = !plan && isLate(item, today);
    const meta = [];
    const add = (node) => { if (meta.length) meta.push(', '); meta.push(node); };
    if (client && item.area === 'work' && item.client) add(String(item.client));
    if (isRepeating(item)) add(repeatText(item));
    if ((date || late) && !plan && dueOf(item)) add(late ? h('span.late', {}, dueLabel(item, today)) : dueLabel(item, today));
    const open = () => {
      // 넓은 화면의 캘린더는 오른쪽 칸이 그날 목록이므로 바로 수정 시트를 연다.
      if (!desktop.matches || (ui.view === '캘린더' && wide.matches)) return openEdit(item.id);
      ui.selected = item.id;
      render();
    };
    const state = `${item.done ? '.done' : ''}${plan ? '.plan' : ''}${desktop.matches && ui.selected === item.id ? '.sel' : ''}`;
    return h(`div.row${state}`, {},
      h('button.tx', { type: 'button', 'data-k': `row-${item.id}`, onclick: open },
        h('b', {}, String(item.title ?? '')),
        meta.length > 0 && h('span.mt', {}, isRepeating(item) && icon('rep'), h('span', {}, meta))),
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
  const empty = (text) => h('div.empty', {}, text, h('button.tbtn', { type: 'button', 'data-k': 'empty-add', onclick: openAdd }, '새 할 일'));
  function doneBlock(key, list, options) {
    if (!list.length) return null;
    const open = !!ui.showDone[key];
    return [
      h('button.more', { type: 'button', 'data-k': 'done', 'aria-expanded': String(open), onclick: () => { ui.showDone[key] = !open; render(); } },
        open ? '완료 접기' : `완료 ${list.length}건 보기`),
      open && h('div', {}, [...list].sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).map((t) => row(t, options))),
    ];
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
    if (Object.keys(state.pending).length || !state.lastSync) return line(null, '저장하는 중');
    return null;
  }

  /* ---------- 화면 ---------- */
  const gear = () => h('button.ib.gear', { type: 'button', 'data-k': 'set', 'aria-label': '설정', onclick: openSettings }, icon('gear'));
  const iconButton = (key, name, label, onclick) => h('button.ib', { type: 'button', 'data-k': key, 'aria-label': label, onclick }, icon(name));
  const titleHead = (title, count) => h('div.hd', {},
    h('div', {}, h('h1', {}, title), h('p', {}, `남은 일 ${count}건`)), h('div.r', {}, gear()));

  function selectDay(date) {
    ui.day = date;
    ui.selected = null;
    render();
  }
  function weekStrip(items) {
    const start = addDays(ui.day, -weekday(ui.day));
    let from = null;
    let swiped = false;
    const strip = h('div.week.rule', {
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
      const has = open.length > 0 || plan.some((t) => !NEAR_DAILY(t));
      return h(`button${date === ui.day ? '.on' : ''}${date === today ? '.today' : ''}`, {
        type: 'button', 'data-k': `wk-${date}`, 'aria-pressed': String(date === ui.day),
        'aria-label': `${monthDay(date)} ${name}요일${late ? ', 지난 마감 있음' : has ? ', 할 일 있음' : ''}`,
        onclick: () => { if (!swiped) selectDay(date); },
      }, name, h('b', {}, String(parts(date).d)), h(`u${late ? '.lt' : has ? '' : '.no'}`));
    }));
    return strip;
  }

  function todayScreen(items, state) {
    const { y, m, d } = parts(ui.day);
    const header = [
      h('div.hd', {}, h('span.num', {}, String(d)),
        h('div', {}, h('h2', {}, `${dayName(ui.day)}요일`), h('p', {}, `${y}년 ${m}월`)),
        h('div.r', {}, ui.day !== today && h('button.tbtn', { type: 'button', 'data-k': 'to-today', onclick: () => selectDay(today) }, '오늘로'), gear())),
      weekStrip(items),
      statusLine(state),
    ];
    if (ui.day !== today) {
      const { real, plan } = onDay(items, ui.day, today);
      return [header,
        group('업무', openFirst(real.filter((t) => t.area !== 'life')), {}),
        group('생활', openFirst(real.filter((t) => t.area === 'life')), {}),
        group('반복 예정', plan, { plan: true }),
        !real.length && !plan.length && empty('이날 할 일이 없습니다')];
    }
    const { groups } = todayView(items, today);
    const of = (name) => groups.find((g) => g.name === name)?.items ?? [];
    return [header,
      group('지난 마감', of('지남'), {}, true),
      group('오늘 업무', of('오늘').filter((t) => t.area !== 'life'), {}),
      group('오늘 생활', of('오늘').filter((t) => t.area === 'life'), {}),
      group('내일', of('내일'), {}),
      group('이번 주', of('이번 주'), { date: true }),
      !groups.length && empty('오늘 할 일이 없습니다')];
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

  function calendar(items) {
    const [year, month] = ui.month.split('-').map(Number);
    const big = wide.matches;
    const cells = [...DAYS].map((d) => h('em', {}, d));
    for (let i = weekday(makeDate(year, month, 1)); i > 0; i--) cells.push(h('span'));
    for (let n = 1; n <= daysInMonth(year, month); n++) {
      const date = makeDate(year, month, n);
      const { real, plan } = onDay(items, date, today);
      const open = real.filter((t) => !t.done && dueOf(t) === date && !NEAR_DAILY(t));
      const planned = plan.filter((t) => !NEAR_DAILY(t));
      // 순서: 지남, 업무, 생활, 예정
      const marks = [
        ...(date < today ? open.map((t) => ['x', 'old', t]) : [
          ...open.filter((t) => t.area !== 'life').map((t) => ['w', '', t]),
          ...open.filter((t) => t.area === 'life').map((t) => ['f', '', t]),
        ]),
        ...planned.map((t) => ['p', 'pl', t]),
      ];
      const content = big
        ? [h('b', {}, String(n)),
          marks.slice(0, 3).map(([mark, cls, t]) => h(`span.line${cls ? `.${cls}` : ''}`, {}, h(`i.${mark}`), h('span', {}, String(t.title)))),
          marks.length > 3 && h('span.line.more-n', {}, `+${marks.length - 3}`)]
        : [String(n), h('span.mk', {}, marks.slice(0, 3).map(([mark]) => h(`i.${mark}`)))];
      cells.push(h(`button${date === ui.date ? '.on' : ''}${date === today ? '.today' : ''}`, {
        type: 'button', 'data-k': `d-${date}`, 'aria-pressed': String(date === ui.date),
        'aria-label': `${monthDay(date)}, 할 일 ${open.length}건, 반복 예정 ${planned.length}건`,
        onclick: () => { ui.date = date; render(); },
      }, content));
    }
    // 넓은 화면의 칸 선이 끊기지 않게 마지막 주를 채운다.
    while (big && (cells.length - 7) % 7) cells.push(h('span'));
    const legend = (mark, label) => h('span', {}, h(`i.${mark}`), label);
    return [
      h(`div.cal${big ? '.big' : ''}`, {}, cells),
      h('div.legend.rule', {}, legend('w', '업무'), legend('f', '생활'), legend('x', '지난 마감'), legend('p', '반복 예정')),
    ];
  }

  function dayList(items) {
    const { real, plan } = onDay(items, ui.date, today);
    return [
      h('h3', {}, h('span', {}, `${monthDay(ui.date)} ${dayName(ui.date)}요일`), h('span', {}, `${real.length + plan.length}건`)),
      h('div', {}, real.map((t) => row(t)), plan.map((t) => row(t, { plan: true }))),
      !real.length && !plan.length && h('div.empty.small', {}, '이날 할 일이 없습니다'),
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
      button('cal', '캘린더', '', '캘린더'),
      clients.length > 0 && h('h3', {}, '거래처'),
      clients.map((c) => button(null, c, open.filter((t) => t.area === 'work' && t.client === c).length, '업무', c)),
      h('button.end', { type: 'button', 'data-k': 's-set', onclick: openSettings }, icon('gear'), h('span', {}, '설정')),
    ];
  }

  const field = (label, ...content) => h('div.f-row', {}, h('label', {}, label), content);

  function detailPanel(items) {
    const element = $('detail');
    const item = alive(items).find((t) => t.id === ui.selected);
    const inCalendar = ui.view === '캘린더' && wide.matches;
    element.classList.toggle('open', !wide.matches && !!item && ui.view !== '캘린더');
    if (inCalendar) return replace(element, dayList(items));
    if (!item) return replace(element, h('div.empty.small', {}, '할 일을 누르면 여기에 자세히 보입니다'));
    const text = (label, value, late) => value && field(label, h(`div.in${late ? '.late' : ''}`, {}, value));
    const due = dueOf(item);
    const late = isLate(item, today);
    replace(element,
      h('div.dh', {}, h('h2', {}, String(item.title ?? '')),
        h('button.tbtn', { type: 'button', onclick: () => { ui.selected = null; render(); } }, '닫기')),
      text('구분', item.area === 'life' ? '생활' : '업무'),
      text('거래처', item.area === 'work' && String(item.client || '')),
      text('마감', due ? `${longDate(due)}${late ? ', 지남' : ''}` : '날짜 없음', late),
      text('반복', repeatText(item)),
      text('상태', item.done && '완료'),
      text('메모', String(item.note || '')),
      h('div.pad', {}, h('button.btn.fill.wide', { type: 'button', 'data-k': 'p-edit', onclick: () => openEdit(item.id) }, '수정')),
      h('button.del', { type: 'button', 'data-k': 'p-del', onclick: () => remove(item.id) }, '할 일 삭제'));
  }

  function renderMain() {
    let state;
    try {
      state = store.load();
    } catch {
      replace($('main'), h('div.status.bad', { role: 'alert' }, icon('warn'), h('span', {}, '기기에 저장된 데이터를 읽지 못했습니다. 덮어쓰지 않았습니다'),
        h('button', { type: 'button', onclick: openSettings }, '설정')));
      replace($('side')); replace($('detail')); replace($('nav')); replace($('fab'));
      return;
    }
    const items = state.doc.items;
    if (!desktop.matches && ui.client !== null) { ui.filter = ui.client || NO_CLIENT; ui.client = null; }
    const screen = { 오늘: todayScreen, 업무: workScreen, 생활: lifeScreen, 캘린더: calendarScreen }[ui.view];
    replace($('main'), screen(items, state));
    replace($('side'), desktop.matches ? sideMenu(items) : []);
    if (desktop.matches) detailPanel(items); else replace($('detail'));
    replace($('nav'), TABS.map(([name, label]) => h('button', {
      type: 'button', 'data-k': `n-${label}`, 'aria-current': ui.view === label ? 'page' : undefined, onclick: () => go(label),
    }, icon(name), h('span', {}, label))));
    // + 버튼은 한 번만 만든다(스크롤 중 숨긴 상태를 유지).
    if (!$('fab').firstElementChild) {
      $('fab').append(h('button.fab', { type: 'button', 'data-k': 'plus', 'aria-label': '할 일 추가', onclick: openAdd }, icon('plus')));
    }
  }

  /* ---------- 시트 ---------- */
  function sheet() {
    const f = ui.sheet;
    const close = () => { ui.sheet = null; render(); };
    const input = (key, tag, props) => h(tag, {
      ...props, 'data-k': `f-${key}`, value: f[key], 'aria-label': props.label,
      oninput: (e) => { f[key] = e.target.value; f.touched = true; },
    });
    const options = (...children) => h('div.opts', {}, children);
    const title = input('title', 'input.title-in', {
      type: 'text', label: '제목', placeholder: '무엇을 할까요',
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submit(); },
    });
    const phrases = !f.id && field('자주 쓰는 말', options(PHRASES[f.area].map((p) => toggleButton(`p-${p}`, p, f.title === p, () => setForm({ title: p })))));
    const area = field('구분', options([['work', '업무'], ['life', '생활']].map(([v, label]) => toggleButton(`a-${v}`, label, f.area === v, () => setForm({ area: v })))));
    const clients = clientNames(store.items());
    const client = f.area === 'work' && field('거래처',
      input('client', 'input.in', { type: 'text', label: '거래처', placeholder: '비워도 됩니다' }),
      !f.id && clients.length > 0 && options(clients.map((c) => toggleButton(`fc-${c}`, c, f.client === c, () => setForm({ client: c })))));
    const quick = [['오늘', today], ['내일', addDays(today, 1)], ['다음 주', addDays(today, 7 - ((weekday(today) + 6) % 7))]];
    const custom = !!f.due && !quick.some(([, value]) => value === f.due);
    const due = field('마감', options(
      quick.map(([label, value]) => toggleButton(`q-${label}`, label, f.due === value, () => setForm({ due: value }))),
      h(`span.pick${custom ? '.on' : ''}`, {}, custom ? monthDay(f.due) : '날짜 선택',
        h('input', {
          type: 'date', 'data-k': 'f-due', value: f.due, 'aria-label': '마감일 직접 선택',
          onclick: (e) => { try { e.target.showPicker?.(); } catch { /* 지원하지 않는 브라우저 */ } },
          onchange: (e) => setForm(e.target.value ? { due: e.target.value } : { due: '', repeat: 'none' }),
        })),
      toggleButton('q-none', '없음', !f.due, () => setForm({ due: '', repeat: 'none' }))));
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
    const content = f.id ? [title, area, client, due, repeat, note, del] : [title, phrases, area, client, due, repeat];
    const name = f.id ? '수정' : '새 할 일';
    return h('div.shade', { onclick: (e) => { if (e.target === e.currentTarget && !f.touched) close(); } },
      h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': name },
        h('div.sh', {}, h('button.tbtn', { type: 'button', 'data-k': 'f-cancel', onclick: close }, '취소'), h('b', {}, name),
          h('button.tbtn', { type: 'button', 'data-k': 'f-save', onclick: submit }, '저장')),
        h('div.body', {}, content)));
  }

  /* ---------- 설정 ---------- */
  function openSettings() {
    const cfg = store.config();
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
    return h('div.settings', { role: 'dialog', 'aria-modal': 'true', 'aria-label': '설정' }, h('div', {},
      h('div.hd', {}, h('div', {}, h('h1', {}, '설정')),
        h('div.r', {}, h('button.tbtn', { type: 'button', 'data-k': 's-close', onclick: () => { ui.settings = null; render(); } }, '닫기'))),
      h('div.rule'),
      field(saved ? 'GitHub 토큰, 저장됨' : 'GitHub 토큰',
        input('token', { type: 'password', label: 'GitHub 토큰', placeholder: saved ? '새 토큰으로 바꿀 때만 입력' : '토큰 붙여넣기' }),
        h('div.two', {},
          h('button.btn.fill', { type: 'button', 'data-k': 's-save', onclick: saveToken }, '토큰 저장'),
          h('button.btn', { type: 'button', 'data-k': 's-check', onclick: checkConnection }, '연결 확인')),
        s.result && h(`div.mt.res${s.result.bad ? '.bad' : ''}`, { role: 'status' }, s.result.text),
        saved && lastSync > 0 && h('div.mt', {}, `마지막 동기화 ${clock(lastSync)}`)),
      field('파일 경로', input('path', { type: 'text', label: '파일 경로' }), h('div.mt', {}, '시험할 때는 todos-test.json')),
      field('기기 이름', input('device', { type: 'text', label: '기기 이름', placeholder: '폰, PC' })),
      h('div.pad', {}, h('button.btn.fill.wide', { type: 'button', 'data-k': 's-apply', onclick: saveSettings }, '설정 저장')),
      h('div.help', {}, h('b', {}, '토큰 발급 방법'),
        h('ol', {}, ['GitHub → Settings → Developer settings', 'Fine-grained tokens → Generate', 'Resource owner: jeju-cj',
          'Only select repositories: todo-data', 'Contents: Read and write'].map((x) => h('li', {}, x))),
        '토큰은 이 기기에만 저장됩니다. 채팅이나 파일로 보내지 마세요.'),
      h('button.del', { type: 'button', 'data-k': 's-clear', disabled: !saved, onclick: clearToken }, '토큰 지우기')));
  }

  function renderLayer() {
    const layer = $('layer');
    const scroller = () => layer.querySelector('.body, .settings');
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
    if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing
      && !ui.sheet && !ui.settings && !e.target.closest?.('input, textarea')) {
      e.preventDefault();
      openAdd();
      return;
    }
    if (e.key !== 'Escape' || e.isComposing) return;
    if (ui.sheet) ui.sheet = null; else if (ui.settings) ui.settings = null; else ui.selected = null;
    render();
  });
  function tick() {
    const now = localDate();
    if (now === today) return;
    if (ui.date === today) Object.assign(ui, { date: now, month: now.slice(0, 7) });
    if (ui.day === today) ui.day = now;
    today = now;
    refresh();
  }
  addEventListener('visibilitychange', () => { tick(); sync.poll(); });
  addEventListener('online', () => { sync.sync(); refresh(); });
  addEventListener('offline', refresh);
  addEventListener('storage', refresh);
  wide.addEventListener('change', render);
  desktop.addEventListener('change', render);
  setInterval(() => { tick(); if (document.visibilityState === 'visible') sync.poll(); }, 30000);

  render();
  sync.sync();
  return { refresh, busy: () => !!(ui.sheet || ui.settings) };
}
