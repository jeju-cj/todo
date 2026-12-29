// PC 넓은 화면의 좌우 칸: 왼쪽 기념일·D-day 모음과 습관 체크, 오른쪽 하루 타임라인과 이번 주.
// 기념일·습관은 settings.json에 둔다(anniversaries, habits, habitDays). 편집 버튼 없이 누르면 바로 고친다.
import { addDays, parts, weekday } from '../core/dates.js';
import { dueOf, onDay } from '../core/filters.js';
import { eventsOn, eventTitle, isAllDay } from '../core/gcal.js';
import { memosOn, titleOf } from '../core/memos.js';
import { h, icon } from './dom.js';
import { CLOCKS, PLACES, clockStyle, clockSvg, kindOf, miniIcon, placeOf, searchPlaces, startTicking, weatherFor, wxIcon } from './clockwx.js';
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

// 오늘 날짜 항목, 없으면 오늘 이전 중 가장 최근 것. 표현(phrase)이 없는 항목은 건너뛴다.
export function pickEnglish(doc, today) {
  const days = Array.isArray(doc?.days) ? doc.days : [];
  let best = null;
  for (const x of days) {
    if (!x || typeof x.phrase !== 'string' || !x.phrase.trim() || x.deleted) continue;
    if (typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || x.date > today) continue;
    if (!best || x.date > best.date || (x.date === best.date && (x.updatedAt ?? 0) >= (best.entry.updatedAt ?? 0))) best = { date: x.date, entry: x };
  }
  return best;
}

export function createPanels({ store, share, today, render, openItem, openSettings = () => {} }) {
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
      const list = anns().map((a) => (a.id === id && typed?.trim() ? { ...a, title: typed.trim() } : a));
      share({ anniversaries: list.filter((a) => a.id !== id || a.title?.trim()) });
    } else {
      const list = habits().map((x) => (x.id === id && typed?.trim() ? { ...x, title: typed.trim() } : x));
      share({ habits: list.filter((x) => x.id !== id || x.title?.trim()) });
    }
  }
  // 바로 다시 그리면 누른 단추가 바뀌어 그 클릭(다른 습관 이름, 도장 칸 등)이 사라진다.
  // 그래서 손을 뗀 뒤 클릭이 처리된 다음에 끝낸다. 그 사이 다른 줄을 고치기 시작했으면 그대로 둔다.
  addEventListener('pointerdown', (e) => {
    if (!editing || (e.target instanceof Element && e.target.closest(`[data-edit="${editing.id}"]`))) return;
    const id = editing.id;
    const later = () => setTimeout(() => { if (editing?.id === id) stopEditing(); });
    addEventListener('pointerup', later, { once: true, capture: true });
    setTimeout(() => { removeEventListener('pointerup', later, true); if (editing?.id === id) stopEditing(); }, 1500);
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

  /* ---------- 습관: 이번 주 도장 칸 (월~일) ---------- */
  // 오늘과 이번 주 지난 날 칸을 누르면 도장이 찍히고, 다시 누르면 지워진다. 이름을 누르면 고치거나 지운다.
  function toggleHabit(id, day = today()) {
    if (day > today()) return;
    const days = { ...habitDays() };
    const list = days[day] ?? [];
    days[day] = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    if (!days[day].length) delete days[day];
    const cut = addDays(today(), -KEEP_DAYS);
    for (const d of Object.keys(days)) if (d < cut) delete days[d];
    share({ habitDays: days });
  }
  const thisWeek = () => {
    const monday = addDays(today(), -((weekday(today()) + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  };
  function startHabitEdit(id) {
    if (editing && editing.id !== id) stopEditing();
    editing = { kind: 'habit', id };
    draft = null;
    render();
    focusSoon(`hb-t-${id}`);
  }
  function deleteHabit(id) {
    editing = null;
    draft = null;
    const days = {};
    for (const [d, list] of Object.entries(habitDays())) {
      const rest = (list ?? []).filter((x) => x !== id);
      if (rest.length) days[d] = rest;
    }
    share({ habits: habits().filter((y) => y.id !== id), habitDays: days });
  }
  function habitRow(x, week) {
    const days = habitDays();
    if (editing?.kind === 'habit' && editing.id === x.id) {
      return h('div.pn-edit.pn-line.hb-edit', { 'data-edit': x.id },
        h('input.pn-in', { type: 'text', value: x.title ?? '', placeholder: '습관 (예: 30분 걷기)', 'data-k': `hb-t-${x.id}`, 'aria-label': '습관 이름',
          oninput: (e) => { draft = e.target.value; }, onkeydown: enterStops }),
        h('button.pn-x', { type: 'button', 'aria-label': '습관 삭제', 'data-k': `hb-x-${x.id}`, onclick: () => deleteHabit(x.id) }, icon('trash')));
    }
    const n = streak(days, x.id, today());
    return h('div.hb-row', {},
      h('button.hb-name', { type: 'button', 'data-k': `hb-${x.id}`, title: n > 1 ? `${n}일째 이어가는 중 · 누르면 고치기` : '누르면 고치기',
        onclick: () => startHabitEdit(x.id), oncontextmenu: (e) => { e.preventDefault(); startHabitEdit(x.id); } }, x.title || '이름 없음'),
      week.map((d) => {
        const on = (days[d] ?? []).includes(x.id);
        const future = d > today();
        return h(`button.hb-st${on ? '.on' : ''}${d === today() ? '.today' : ''}`, {
          type: 'button', disabled: future, 'aria-pressed': String(on), 'data-k': `hb-st-${x.id}-${d}`,
          'aria-label': `${x.title} ${DAYS[weekday(d)]}요일 ${on ? '도장 지우기' : '도장 찍기'}`,
          onclick: () => toggleHabit(x.id, d),
        }, on && icon('check'));
      }));
  }
  function habitBlock() {
    const list = habits();
    const week = thisWeek();
    const todayDone = list.filter((x) => (habitDays()[today()] ?? []).includes(x.id)).length;
    return h('section.pn.hb', { 'data-pn': 'habit' },
      grip('습관', list.length > 0 && `오늘 ${todayDone}/${list.length}`),
      list.length > 0 && h('div.hb-row.hb-head', { 'aria-hidden': 'true' }, h('span'),
        week.map((d) => h(`span${d === today() ? '.today' : ''}`, {}, DAYS[weekday(d)]))),
      list.map((x) => habitRow(x, week)),
      h('button.pn-add', { type: 'button', 'data-k': 'hb-add', onclick: () => {
        if (editing) stopEditing();
        const id = newId('h');
        editing = { kind: 'habit', id };
        draft = null;
        share({ habits: [...habits(), { id, title: '' }] });
        focusSoon(`hb-t-${id}`);
      } }, icon('plus'), '습관'));
  }

  /* ---------- 오늘의 영어·중국어: 피클이 매일 올리는 english.json, chinese.json ---------- */
  function langBlock(key, boxName, title, lang) {
    let box = null;
    try { box = store.box(boxName); } catch { /* 읽지 못하면 비어 있는 것으로 */ }
    const pick = pickEnglish(box?.doc, today());
    let body;
    if (!pick) {
      body = h('p.pn-empty', {}, box?.state === 'error' ? `${title}를 불러오지 못했어요.` : '아직 올라온 표현이 없어요.');
    } else {
      const x = pick.entry;
      const t = (v) => (typeof v === 'string' && v.trim() ? v : null);
      body = h(`div.en.en-${lang}`, {},
        pick.date !== today() && h('small.en-old', {}, `${short(pick.date)} 표현`),
        h('b.en-ph', { lang }, String(x.phrase)),
        t(x.pinyin) && h('small.en-py', { lang: 'zh-Latn' }, x.pinyin),
        t(x.pron) && h('small.en-pr', {}, x.pron),
        t(x.meaning) && h('p.en-me', {}, x.meaning),
        t(x.example) && h('p.en-ex', { lang }, x.example, t(x.examplePinyin) && h('span.en-expy', { lang: 'zh-Latn' }, x.examplePinyin)),
        t(x.exampleKo) && h('p.en-ko', {}, x.exampleKo),
        t(x.tip) && h('p.en-tip', {}, x.tip));
    }
    return h(`section.pn.en-pn`, { 'data-pn': key }, grip(title), body);
  }
  const englishBlock = () => langBlock('en', 'english', '오늘의 영어', 'en');
  const chineseBlock = () => langBlock('zh', 'chinese', '오늘의 중국어', 'zh');

  /* ---------- 시계 ---------- */
  function clockBlock() {
    startTicking();
    return h('section.pn.ck-pn', { 'data-pn': 'clock' },
      grip('시계', null, 'clock', true),
      h('div.ck-box', {}, clockSvg(shared().clockStyle)));
  }

  /* ---------- 날씨: 아이콘·숫자 위주 ---------- */
  let wxOpen = (() => { try { return !!localStorage.getItem('jejucj.todo.wxopen'); } catch { return false; } })();
  function wxBlock() {
    const place = placeOf(shared().wxPlace);
    const { wx, at, loading } = weatherFor(place, render);
    const hm = (t) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
    let body;
    if (!wx) {
      body = h('p.pn-empty', {}, loading ? '날씨를 불러오는 중' : '날씨를 불러오지 못했어요. 잠시 뒤 다시 해 볼게요.');
    } else {
      const [kind, word] = kindOf(wx.code);
      body = [
        h('div.wx-now', { title: `${word} · ${hm(at)} 기준` },
          wxIcon(kind),
          h('b.wx-t', {}, `${wx.t}°`),
          h('span.wx-hl', {}, h('span', {}, `${wx.hi}°`), h('span', {}, `${wx.lo}°`)),
          h('span.wx-mx', {},
            h('span', { title: '오늘 강수 확률' }, miniIcon('umbrella'), `${wx.rain ?? '-'}%`),
            h('span', { title: `${wx.dir}풍` }, miniIcon('wind'), `${wx.wind}m/s`))),
        wx.hours.length > 0 && h('div.wx-hours', {}, wx.hours.map((x) => h('div.wx-hr', {},
          h('span', {}, `${x.h}시`), wxIcon(kindOf(x.code)[0]), h('b', {}, `${x.t}°`),
          h(`small${x.p >= 50 ? '.wet' : ''}`, {}, x.p != null && x.p >= 20 ? `${x.p}%` : '')))),
        // 주간 예보: 평소엔 내일 한 줄, 누르면 6일 모두(다시 누르면 접힘). 펼침 여부는 이 기기에만 둔다
        wx.days?.length > 0 && h('button.wx-days', {
          type: 'button', 'data-k': 'wx-days', 'aria-expanded': String(wxOpen), title: wxOpen ? '접기' : '주간 예보 펼치기',
          onclick: () => { wxOpen = !wxOpen; try { localStorage.setItem('jejucj.todo.wxopen', wxOpen ? '1' : ''); } catch { /* 저장 못 해도 화면은 바뀐다 */ } render(); },
        }, (wxOpen ? wx.days : wx.days.slice(0, 1)).map((x, i) => h('div.wx-day', {},
          h('span.wx-dn', {}, i === 0 ? '내일' : DAYS[weekday(x.date)]), wxIcon(kindOf(x.code)[0]),
          h(`small${x.p >= 50 ? '.wet' : ''}`, {}, x.p != null && x.p >= 20 ? `${x.p}%` : ''),
          h('span.wx-lh', {}, h('span', {}, `${x.lo}°`), h('b', {}, `${x.hi}°`)),
          i === 0 ? icon('next') : h('i')))),
      ];
    }
    return h('section.pn.wx-pn', { 'data-pn': 'wx' }, grip('날씨', place.name, 'wx', true), body);
  }

  /* ---------- 설정 화면: 시계 모양, 날씨 지역 ---------- */
  let found = null; // 지역 검색 결과
  function clockSettings() {
    const now = clockStyle(shared().clockStyle);
    return h('div.ck-pick', {}, CLOCKS.map(([k, label]) => h('button.ck-opt', {
      type: 'button', 'aria-pressed': String(now === k), 'data-k': `set-ck-${k}`, onclick: () => share({ clockStyle: k }),
    }, clockSvg(k), h('span', {}, label))));
  }
  function wxSettings(rerender) {
    const now = placeOf(shared().wxPlace);
    const pick = (p) => { found = null; share({ wxPlace: { name: p.name, lat: p.lat, lon: p.lon } }); };
    const go = async (input) => {
      const text = input.value.trim();
      if (!text) return;
      found = { text, list: null };
      rerender();
      try { found = { text, list: await searchPlaces(text) }; } catch { found = { text, list: [], bad: true }; }
      rerender();
    };
    const presets = PLACES.some((p) => p.name === now.name) ? PLACES : [now, ...PLACES];
    return [
      h('div.opts', {}, presets.map((p) => h('button', { type: 'button', 'aria-pressed': String(p.name === now.name), 'data-k': `set-wx-${p.name}`, onclick: () => pick(p) }, p.name))),
      h('div.wx-find', {},
        h('input.in', { type: 'text', placeholder: '다른 지역 찾기 (예: 부산, 한림)', 'aria-label': '날씨 지역 찾기', 'data-k': 'set-wx-q', value: found?.text ?? '',
          onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); go(e.target); } } }),
        h('button.btn', { type: 'button', 'data-k': 'set-wx-go', onclick: (e) => go(e.currentTarget.previousElementSibling) }, '찾기')),
      found && (found.list === null ? h('div.cap', {}, '찾는 중')
        : found.list.length ? h('div.wx-found', {}, found.list.map((p, i) => h('button', { type: 'button', 'data-k': `set-wx-r${i}`, onclick: () => pick(p) }, h('b', {}, p.name), h('small', {}, p.sub))))
          : h('div.cap', {}, found.bad ? '지역을 찾지 못했어요. 인터넷 연결을 확인해 주세요.' : '맞는 지역이 없어요. 다른 이름으로 찾아 주세요.')),
    ];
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
  const KEYS = ['en', 'zh', 'clock', 'wx', 'tl', 'wk', 'ann', 'habit'];
  const DEFAULT = { left: ['en', 'zh', 'habit'], right: ['clock', 'wx', 'ann', 'tl', 'wk'] }; // 시계·날씨 맨 위, D-day는 타임라인 위
  function layout() {
    const saved = shared().panelLayout;
    const clean = (list) => (Array.isArray(list) ? list.filter((k, i) => KEYS.includes(k) && list.indexOf(k) === i) : []);
    let left = clean(saved?.left);
    let right = clean(saved?.right).filter((k) => !left.includes(k));
    if (!saved) { left = [...DEFAULT.left]; right = [...DEFAULT.right]; }
    // 새로 생긴 패널: 시계·날씨는 오른쪽 맨 위, 나머지는 기본 쪽 끝
    const fresh = KEYS.filter((k) => !left.includes(k) && !right.includes(k));
    right.unshift(...fresh.filter((k) => k === 'clock' || k === 'wx'));
    // 오늘의 영어·중국어는 왼쪽 위(영어 바로 아래에 중국어)
    for (const k of ['zh', 'en']) if (fresh.includes(k)) { const at = k === 'zh' && left.includes('en') ? left.indexOf('en') + 1 : 0; left.splice(at, 0, k); }
    for (const k of fresh) if (!['clock', 'wx', 'en', 'zh'].includes(k)) (DEFAULT.left.includes(k) ? left : right).push(k);
    return { left, right };
  }
  let dragging = null;
  // bare: 제목 글자 없이 얇은 손잡이 줄만(시계·날씨). 끌기·끄기·설정은 그대로
  function grip(title, aside, setKey, bare = false) {
    return h(`h3.pn-grip${bare ? '.bare' : ''}`, {
      'aria-label': bare ? `${title} 패널` : undefined,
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
    }, bare ? null : title, aside && h('span.pn-aside', {}, aside),
    setKey && h('button.pn-set', { type: 'button', draggable: 'false', 'aria-label': `${title} 설정`, title: '설정', 'data-k': `pn-set-${setKey}`,
      onmousedown: (e) => e.stopPropagation(), onclick: () => openSettings(setKey) }, icon('gear')),
    // 패널 끄기: 제목 줄 오른쪽 X. 다시 켜기는 설정의 '좌우 칸'
    h('button.pn-off', { type: 'button', draggable: 'false', 'aria-label': `${title} 패널 끄기`, title: '패널 끄기 (설정에서 다시 켤 수 있어요)',
      onmousedown: (e) => e.stopPropagation(),
      onclick: (e) => { const key = e.currentTarget.closest('[data-pn]')?.dataset.pn; if (key) setHidden(key, true); } }, icon('x')));
  }
  const NAMES = { en: '오늘의 영어', zh: '오늘의 중국어', clock: '시계', wx: '날씨', ann: '기념일·D-day', tl: '하루 타임라인', wk: '이번 주', habit: '습관' };
  const hidden = () => (Array.isArray(shared().panelHidden) ? shared().panelHidden.filter((k) => KEYS.includes(k)) : []);
  function setHidden(key, off) {
    if (editing) stopEditing();
    const rest = hidden().filter((k) => k !== key);
    share({ panelHidden: off ? [...rest, key] : rest });
  }
  // 설정 화면의 켜기·끄기 스위치
  function switches() {
    const { left, right } = layout();
    const off = hidden();
    return [...left.map((k) => [k, '왼쪽']), ...right.map((k) => [k, '오른쪽'])].map(([k, side]) => h(`button.sw${off.includes(k) ? '' : '.on'}`, {
      type: 'button', role: 'switch', 'aria-checked': String(!off.includes(k)), 'data-k': `set-pn-${k}`,
      onclick: () => setHidden(k, !off.includes(k)),
    }, h('span', {}, NAMES[k], h('small.sw-sub', {}, ` ${side}`)), h('i')));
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
        // 꺼 둔 패널은 화면에 없으니 원래 쪽 끝에 그대로 둔다
        next[side] = [...order, ...next[side].filter((k) => !order.includes(k))];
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
      en: englishBlock,
      zh: chineseBlock,
      clock: clockBlock,
      wx: wxBlock,
    };
    const off = hidden();
    return zone(side, layout()[side].filter((k) => !off.includes(k)).map((k) => make[k]()));
  }

  return { renderZone, switches, clockSettings, wxSettings, isEditing: () => !!editing };
}

function focusSoon(key) {
  setTimeout(() => {
    const el = document.querySelector(`[data-k="${CSS.escape(key)}"]`);
    el?.focus();
    if (el?.select) el.select();
  });
}
