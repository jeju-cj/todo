// PC 넓은 화면의 좌우 칸: 왼쪽 기념일·D-day 모음과 습관 체크, 오른쪽 하루 타임라인과 이번 주.
// 기념일·습관은 settings.json에 둔다(anniversaries, habits, habitDays). 편집 버튼 없이 누르면 바로 고친다.
import { addDays, parts, weekday } from '../core/dates.js';
import { dueOf, onDay } from '../core/filters.js';
import { eventsOn, eventTitle, isAllDay } from '../core/gcal.js';
import { memosOn, titleOf } from '../core/memos.js';
import { h, icon } from './dom.js';
import { DAYS, monthDay } from './format.js';

const KEEP_DAYS = 70; // 습관 기록은 최근 70일만 둔다
const HOUR = 40;      // 타임라인 1시간 높이(px)
const newId = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const dayDiff = (a, b) => Math.round((Date.UTC(...ymd(a)) - Date.UTC(...ymd(b))) / 864e5);
const ymd = (s) => { const { y, m, d } = parts(s); return [y, m - 1, d]; };
const ddText = (n) => (n === 0 ? 'D-day' : n > 0 ? `D-${n}` : `D+${-n}`);
const short = (d) => `${parts(d).m}/${parts(d).d}`;

// 매년 반복이면 오늘 이후의 가장 가까운 날
export function nextDate(a, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date ?? '')) return null; // 생일처럼 오래전 해도 받는다
  if (!a.yearly) return a.date;
  const [, m, d] = a.date.split('-').map(Number); // parts()는 1970년 전 날짜를 받지 않는다
  const y = parts(today).y;
  const pick = (yy) => `${yy}-${String(m).padStart(2, '0')}-${String(Math.min(d, new Date(yy, m, 0).getDate())).padStart(2, '0')}`;
  const thisYear = pick(y);
  return thisYear >= today ? thisYear : pick(y + 1);
}

// 오늘 했으면 오늘부터, 아니면 어제부터 거꾸로 센 연속 일수
export function streak(days, id, today) {
  let n = 0;
  let d = (days[today] ?? []).includes(id) ? today : addDays(today, -1);
  while ((days[d] ?? []).includes(id)) { n++; d = addDays(d, -1); }
  return n;
}

export function createPanels({ store, share, today, render, openItem }) {
  let editing = null; // { kind: 'ann'|'habit', id }

  const shared = () => store.shared() ?? {};
  const anns = () => (Array.isArray(shared().anniversaries) ? shared().anniversaries : []);
  const habits = () => (Array.isArray(shared().habits) ? shared().habits : []);
  const habitDays = () => (shared().habitDays && typeof shared().habitDays === 'object' ? shared().habitDays : {});

  // 입력 중인 글자(아직 칸을 떠나지 않은 것). 끝낼 때 함께 저장한다.
  let draft = null;
  // 편집 중인 줄 밖을 누르면 끝낸다. 제목이 빈 새 줄은 지운다.
  function stopEditing() {
    if (!editing) return;
    const { kind, id } = editing;
    editing = null;
    const typed = draft;
    draft = null;
    if (kind === 'ann') {
      const list = anns().map((a) => (a.id === id && typed != null ? { ...a, title: typed.trim() } : a));
      share({ anniversaries: list.filter((a) => a.id !== id || a.title?.trim()) });
    } else {
      const list = habits().map((x) => (x.id === id && typed != null ? { ...x, title: typed.trim() } : x));
      share({ habits: list.filter((x) => x.id !== id || x.title?.trim()) });
    }
  }
  addEventListener('pointerdown', (e) => {
    if (editing && !(e.target instanceof Element && e.target.closest(`[data-edit="${editing.id}"]`))) stopEditing();
  }, true);
  const enterStops = (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); stopEditing(); } if (e.key === 'Escape') stopEditing(); };

  /* ---------- 기념일·D-day ---------- */
  const putAnn = (id, patch) => share({ anniversaries: anns().map((a) => (a.id === id ? { ...a, ...patch } : a)) });
  function annRow(a) {
    const next = nextDate(a, today());
    const n = next ? dayDiff(next, today()) : null;
    if (editing?.kind === 'ann' && editing.id === a.id) {
      return h('div.pn-edit', { 'data-edit': a.id },
        h('input.pn-in', { type: 'text', value: a.title ?? '', placeholder: '이름 (예: 한라마트 창립 행사)', 'data-k': `ann-t-${a.id}`, 'aria-label': '기념일 이름',
          oninput: (e) => { draft = e.target.value; }, onchange: (e) => { if (editing?.id !== a.id) return; draft = null; putAnn(a.id, { title: e.target.value.trim() }); }, onkeydown: enterStops }),
        h('div.pn-line', {},
          h('input.pn-in.pn-date', { type: 'date', value: a.date ?? '', 'data-k': `ann-d-${a.id}`, 'aria-label': '날짜',
            onchange: (e) => { if (editing?.id === a.id && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) putAnn(a.id, { date: e.target.value }); } }),
          h('button.pn-chip', { type: 'button', 'aria-pressed': String(!!a.yearly), 'data-k': `ann-y-${a.id}`, onclick: () => putAnn(a.id, { yearly: !a.yearly }) }, '매년'),
          h('button.pn-x', { type: 'button', 'aria-label': '기념일 삭제', 'data-k': `ann-x-${a.id}`, onclick: () => { editing = null; share({ anniversaries: anns().filter((x) => x.id !== a.id) }); } }, icon('trash'))));
    }
    return h('button.pn-row', { type: 'button', 'data-k': `ann-${a.id}`, onclick: () => { editing = { kind: 'ann', id: a.id }; render(); focusSoon(`ann-t-${a.id}`); } },
      h('span.pn-txt', {}, h('span.pn-name', {}, a.title || '이름 없음'), next && h('small', {}, `${short(next)} (${DAYS[weekday(next)]})${a.yearly ? ' · 매년' : ''}`)),
      n !== null && h(`span.pn-dd${n < 0 ? '.past' : n === 0 ? '.now' : n <= 7 ? '.near' : ''}`, {}, ddText(n)));
  }
  function anniversaryBlock() {
    const list = [...anns()].sort((a, b) => {
      const da = nextDate(a, today()) ?? '9999'; const db = nextDate(b, today()) ?? '9999';
      const pa = da < today(); const pb = db < today();
      return pa !== pb ? (pa ? 1 : -1) : da.localeCompare(db);
    });
    return h('section.pn', { 'data-pn': 'ann' },
      grip('기념일·D-day'),
      list.map(annRow),
      h('button.pn-add', { type: 'button', 'data-k': 'ann-add', onclick: () => {
        const id = newId('a');
        editing = { kind: 'ann', id };
        share({ anniversaries: [...anns(), { id, title: '', date: today(), yearly: true }] });
        focusSoon(`ann-t-${id}`);
      } }, icon('plus'), '기념일'));
  }

  /* ---------- 습관 ---------- */
  function toggleHabit(id) {
    const days = { ...habitDays() };
    const list = days[today()] ?? [];
    days[today()] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    if (!days[today()].length) delete days[today()];
    const cut = addDays(today(), -KEEP_DAYS);
    for (const d of Object.keys(days)) if (d < cut) delete days[d];
    share({ habitDays: days });
  }
  function habitRow(x) {
    const days = habitDays();
    const done = (days[today()] ?? []).includes(x.id);
    const week = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6));
    if (editing?.kind === 'habit' && editing.id === x.id) {
      return h('div.pn-edit.pn-line', { 'data-edit': x.id },
        h('input.pn-in', { type: 'text', value: x.title ?? '', placeholder: '습관 (예: 30분 걷기)', 'data-k': `hb-t-${x.id}`, 'aria-label': '습관 이름',
          oninput: (e) => { draft = e.target.value; }, onchange: (e) => { if (editing?.id !== x.id) return; draft = null; share({ habits: habits().map((y) => (y.id === x.id ? { ...y, title: e.target.value.trim() } : y)) }); }, onkeydown: enterStops }),
        h('button.pn-x', { type: 'button', 'aria-label': '습관 삭제', 'data-k': `hb-x-${x.id}`, onclick: () => { editing = null; share({ habits: habits().filter((y) => y.id !== x.id) }); } }, icon('trash')));
    }
    const n = streak(days, x.id, today());
    return h('div.pn-habit', {},
      h(`button.pn-ck${done ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(done), 'aria-label': `${x.title} 오늘 했어요`, 'data-k': `hb-ck-${x.id}`, onclick: () => toggleHabit(x.id) }, icon('check')),
      h('button.pn-hname', { type: 'button', 'data-k': `hb-${x.id}`, onclick: () => { editing = { kind: 'habit', id: x.id }; render(); focusSoon(`hb-t-${x.id}`); } },
        h('span.pn-name', {}, x.title || '이름 없음'),
        h('span.pn-week', { 'aria-hidden': 'true' }, week.map((d) => h(`i${(days[d] ?? []).includes(x.id) ? '.on' : ''}`))),
        n > 1 && h('small', {}, `${n}일째`)));
  }
  function habitBlock() {
    return h('section.pn', { 'data-pn': 'habit' },
      grip('습관'),
      habits().map(habitRow),
      h('button.pn-add', { type: 'button', 'data-k': 'hb-add', onclick: () => {
        const id = newId('h');
        editing = { kind: 'habit', id };
        share({ habits: [...habits(), { id, title: '' }] });
        focusSoon(`hb-t-${id}`);
      } }, icon('plus'), '습관'));
  }

  /* ---------- 하루 타임라인 ---------- */
  const minutes = (hhmm) => { const [a, b] = String(hhmm).split(':').map(Number); return a * 60 + (b || 0); };
  function timelineBlock(date, items, events) {
    const evs = eventsOn(events, date);
    const allDay = evs.filter((e) => isAllDay(e));
    const timed = evs.filter((e) => !isAllDay(e)).map((e) => {
      const s = minutes(e.start.slice(11, 16));
      const end = e.end && e.end.slice(0, 10) === e.start.slice(0, 10) ? minutes(e.end.slice(11, 16)) : s + 60;
      return { kind: 'evt', s, e: Math.max(end, s + 30), title: eventTitle(e) };
    });
    const { real } = onDay(items, date, today());
    const tasks = real.filter((t) => !t.deleted && dueOf(t) === date && /^\d{2}:\d{2}$/.test(t.time ?? ''))
      .map((t) => ({ kind: t.area === 'life' ? 'life' : 'work', s: minutes(t.time), e: minutes(t.time) + 30, title: String(t.title ?? ''), id: t.id, done: t.done }));
    // 시간 없는 일(종일 일정·시간 안 정한 할 일)은 '이번 주'처럼 점 + 제목 줄로
    const loose = [
      ...allDay.map((e) => ({ mark: 'g', text: eventTitle(e) })),
      ...real.filter((t) => !t.done && dueOf(t) === date && !/^\d{2}:\d{2}$/.test(t.time ?? ''))
        .map((t) => ({ mark: t.area === 'life' ? 'f' : 'w', text: String(t.title ?? ''), id: t.id })),
    ];
    const blocks = [...timed, ...tasks].sort((a, b) => a.s - b.s);
    const from = Math.min(8, ...blocks.map((b) => Math.floor(b.s / 60)));
    const to = Math.max(20, ...blocks.map((b) => Math.ceil(b.e / 60)));
    // 겹치는 블록은 옆으로 나란히
    const lanes = [];
    for (const b of blocks) {
      let i = lanes.findIndex((end) => end <= b.s);
      if (i < 0) { i = lanes.length; lanes.push(0); }
      lanes[i] = b.e;
      b.lane = i;
    }
    const width = lanes.length || 1;
    const grid = h('div.tl', {});
    grid.style.height = `${(to - from) * HOUR}px`;
    for (let hr = from; hr <= to; hr++) {
      const line = h('div.tl-h', {}, h('span', {}, `${hr}시`));
      line.style.top = `${(hr - from) * HOUR}px`;
      grid.append(line);
    }
    for (const b of blocks) {
      const el = h(b.id ? 'button' : 'div', b.id ? { type: 'button', 'data-k': `tl-${b.id}`, onclick: () => openItem(b.id) } : {},
        h('b', {}, b.title), h('small', {}, `${Math.floor(b.s / 60)}:${String(b.s % 60).padStart(2, '0')}`));
      el.className = `tl-b ${b.kind}${b.done ? ' done' : ''}`;
      el.style.top = `${((b.s / 60) - from) * HOUR}px`;
      el.style.height = `${Math.max(20, ((b.e - b.s) / 60) * HOUR - 2)}px`;
      el.style.left = `calc(40px + (100% - 40px) * ${b.lane / width})`;
      el.style.width = `calc((100% - 40px) / ${width} - 3px)`;
      grid.append(el);
    }
    if (date === today()) {
      const now = new Date();
      const m = now.getHours() * 60 + now.getMinutes();
      if (m >= from * 60 && m <= to * 60) {
        const line = h('div.tl-now');
        line.style.top = `${((m / 60) - from) * HOUR}px`;
        grid.append(line);
      }
    }
    return h('section.pn.rail-tl', { 'data-pn': 'tl' },
      grip(date === today() ? '오늘 타임라인' : `${monthDay(date)} 타임라인`),
      blocks.length > 0 && grid,
      loose.length > 0 && h('div.wk-rows.tl-list', {}, loose.map((r) => (r.id
        ? h('button.wk-r', { type: 'button', 'data-k': `tl-r-${r.id}`, onclick: () => openItem(r.id) }, h(`i.${r.mark}`), h('span', {}, r.text))
        : h('div.wk-r', {}, h(`i.${r.mark}`), h('span', {}, r.text))))),
      !blocks.length && !loose.length && h('p.pn-empty', {}, date === today() ? '오늘은 일정이 없어요.' : '이날은 일정이 없어요.'));
  }

  /* ---------- 이번 주 ---------- */
  function weekBlock(date, items, memos, events) {
    const days = [];
    for (let k = 1; k <= 7; k++) {
      const day = addDays(date, k);
      const { real, plan } = onDay(items, day, today());
      const rows = [
        ...eventsOn(events, day).map((e) => ({ mark: 'g', text: eventTitle(e) })),
        ...real.filter((t) => !t.done && dueOf(t) === day).map((t) => ({ mark: t.area === 'life' ? 'f' : 'w', text: String(t.title ?? ''), id: t.id })),
        ...plan.filter((t) => t.repeat !== 'daily' && t.repeat !== 'weekdays').map((t) => ({ mark: 'p', text: String(t.title ?? ''), id: t.id })),
        ...memosOn(memos, day).map((m) => ({ mark: 'sq', text: titleOf(m) })),
      ];
      days.push(h('div.wk-day', {},
        h('div.wk-d', {}, h('b', {}, String(parts(day).d)), h('span', {}, DAYS[weekday(day)])),
        rows.length
          ? h('div.wk-rows', {}, rows.map((r) => (r.id
            ? h('button.wk-r', { type: 'button', 'data-k': `wk-r-${r.id}-${day}`, onclick: () => openItem(r.id) }, h(`i.${r.mark}`), h('span', {}, r.text))
            : h('div.wk-r', {}, h(`i.${r.mark}`), h('span', {}, r.text)))))
          : h('div.wk-rows.none', {}, '—')));
    }
    return h('section.pn.rail-wk', { 'data-pn': 'wk' }, grip('이번 주'), days);
  }

  /* ---------- 끌어서 옮기기: 패널 제목을 잡고 왼쪽·오른쪽 칸 어디로든. 배치는 settings.json의 panelLayout ---------- */
  const KEYS = ['tl', 'wk', 'ann', 'habit'];
  const DEFAULT = { left: ['habit'], right: ['ann', 'tl', 'wk'] }; // D-day는 타임라인 위
  function layout() {
    const saved = shared().panelLayout;
    const clean = (list) => (Array.isArray(list) ? list.filter((k, i) => KEYS.includes(k) && list.indexOf(k) === i) : []);
    let left = clean(saved?.left);
    let right = clean(saved?.right).filter((k) => !left.includes(k));
    if (!saved) { left = [...DEFAULT.left]; right = [...DEFAULT.right]; }
    for (const k of KEYS) if (!left.includes(k) && !right.includes(k)) (DEFAULT.left.includes(k) ? left : right).push(k);
    return { left, right };
  }
  let dragging = null;
  function grip(title) {
    return h('h3.pn-grip', {
      draggable: 'true', title: '끌어서 옮기기',
      ondragstart: (e) => {
        const sec = e.currentTarget.closest('[data-pn]');
        dragging = sec.dataset.pn;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragging);
        try { e.dataTransfer.setDragImage(sec, 24, 12); } catch { /* 지원하지 않는 브라우저 */ }
        requestAnimationFrame(() => { sec.classList.add('pn-moving'); document.body.classList.add('pn-dragging'); });
      },
      ondragend: () => { dragging = null; document.body.classList.remove('pn-dragging'); document.querySelectorAll('.pn-moving').forEach((x) => x.classList.remove('pn-moving')); clearMarks(); },
    }, title);
  }
  const clearMarks = () => document.querySelectorAll('.pn-drop').forEach((x) => x.remove());
  function dropIndex(zone, y) {
    const secs = [...zone.querySelectorAll(':scope > [data-pn]')].filter((x) => x.dataset.pn !== dragging);
    const i = secs.findIndex((x) => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { secs, i: i < 0 ? secs.length : i };
  }
  function zone(side, blocks) {
    return h('div.pn-zone', {
      'data-zone': side,
      ondragover: (e) => {
        if (!dragging) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const z = e.currentTarget;
        const { secs, i } = dropIndex(z, e.clientY);
        clearMarks();
        const mark = h('div.pn-drop');
        if (secs[i]) z.insertBefore(mark, secs[i]); else z.append(mark);
      },
      ondragleave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) clearMarks(); },
      ondrop: (e) => {
        e.preventDefault();
        const key = dragging || e.dataTransfer.getData('text/plain');
        if (!KEYS.includes(key)) return;
        const { secs, i } = dropIndex(e.currentTarget, e.clientY);
        clearMarks();
        const order = secs.map((x) => x.dataset.pn);
        order.splice(i, 0, key);
        const now = layout();
        const next = { left: now.left.filter((k) => k !== key), right: now.right.filter((k) => k !== key) };
        next[side] = order;
        dragging = null;
        share({ panelLayout: next });
      },
    }, blocks);
  }
  // ctx: { date, items, memos, events }
  function renderZone(side, ctx) {
    const make = {
      tl: () => timelineBlock(ctx.date, ctx.items, ctx.events),
      wk: () => weekBlock(ctx.date, ctx.items, ctx.memos, ctx.events),
      ann: anniversaryBlock,
      habit: habitBlock,
    };
    return zone(side, layout()[side].map((k) => make[k]()));
  }

  return { renderZone, isEditing: () => !!editing };
}

function focusSoon(key) {
  setTimeout(() => {
    const el = document.querySelector(`[data-k="${CSS.escape(key)}"]`);
    el?.focus();
    if (el?.select) el.select();
  });
}
