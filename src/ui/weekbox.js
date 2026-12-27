// 오늘·날짜 화면의 달력: 한 주(접힘) ↔ 그 달(펼침). design/EXPAND.md
// 스타일은 CSSOM(el.style)으로만 바꾼다(CSP가 style 속성을 막는다).
import { addDays, parts } from '../core/dates.js';
import { axisOf, dragProgress, keyTarget, monthGrid, monthStep, releaseOpen, ROW } from '../core/expand.js';
import { hasHolidayData } from '../core/holidays.js';
import { h } from './dom.js';
import { DAYS } from './format.js';

const KEY = 'todo.calOpen'; // 기기별 기억(동기화하지 않음)
const ANIM_MS = 320; // styles.css의 .weekbox.anim 시간과 같게
const SLIDE_MS = 220;
const FADE_MS = 120;
const EASE = 'cubic-bezier(.32,.72,0,1)';
const SWIPE = 40;
const HOVER_MS = 180;   // PC: 마우스를 올리고 잠깐 뒤에 미리보기
const HOLD_MS = 450;    // 폰: 길게 누르기
const HOLD_SLOP = 8;    // 이만큼 움직이면 길게 누르기가 아니다
const PEEK_ROWS = 5;    // 미리보기는 요약만, 나머지는 '외 N건'

const LEGEND = [['w', '업무'], ['f', '생활'], ['x', '지남'], ['p', '예정'], ['sq', '메모'], ['g', '일정']];

// describe(date) → { late, has, holiday, name, marks, label, openLabel }
export function createWeekBox({ today, selected, select, onIdle }) {
  let open = false;
  try { open = localStorage.getItem(KEY) === '1'; } catch { /* 기억하지 못해도 동작한다 */ }
  let box = null;      // 지금 화면의 .weekbox
  let gesture = null;
  let timer;

  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function apply(el, p) {
    const { weeks, index } = el.grid_;
    el.querySelector('.clip').style.height = `${ROW + ROW * (weeks - 1) * p}px`;
    el.querySelector('.grid').style.transform = `translateY(${-ROW * index * (1 - p)}px)`;
    el.style.setProperty('--p', String(p));
    const more = el.querySelector('.more-rows');
    // 붙기 전에는 높이를 잴 수 없다. 멈추면 settle에서 auto로 둔다.
    more.style.height = `${(more.firstElementChild.offsetHeight || 20) * p}px`;
  }
  // 멈춘 상태의 표시: 접힘이면 다른 주는 누를 수 없고, 펼침이면 다른 달 날짜는 숨긴다.
  function settle(el) {
    const { index } = el.grid_;
    el.classList.remove('anim', 'drag');
    el.classList.toggle('open', open);
    apply(el, open ? 1 : 0);
    el.querySelectorAll('.grid button').forEach((b, i) => {
      b.inert = !open && Math.floor(i / 7) !== index;
      b.setAttribute('aria-label', b.labels_[open ? 1 : 0]);
    });
    const more = el.querySelector('.more-rows');
    more.style.height = open ? 'auto' : '0px';
    more.setAttribute('aria-hidden', String(!open));
    const grip = el.querySelector('.grip');
    grip.setAttribute('aria-expanded', String(open));
    grip.setAttribute('aria-label', open ? '달력 접기' : '달력 펼치기');
    el.closest('#main')?.querySelectorAll('.cal-nav').forEach((b) => { b.hidden = !open; });
  }

  // auto 높이에서는 움직일 수 없어 지금 높이를 px로 바꿔 둔다.
  const fix = (el) => {
    const more = el.querySelector('.more-rows');
    more.style.height = `${more.offsetHeight}px`;
  };

  function setOpen(next) {
    open = next;
    try { localStorage.setItem(KEY, open ? '1' : '0'); } catch { /* 저장 실패는 무시 */ }
    const el = box;
    if (!el?.isConnected) return;
    clearTimeout(timer);
    if (calm()) return settle(el);
    fix(el);
    el.classList.remove('open', 'drag');
    void el.offsetHeight; // 지금 위치에서부터 움직인다
    el.classList.add('anim');
    apply(el, open ? 1 : 0);
    timer = setTimeout(() => settle(el), ANIM_MS);
  }

  // 달이 바뀌어 주 수가 달라지면 높이도 맞춰 움직인다.
  function move(date) {
    const before = box?.querySelector('.clip').offsetHeight;
    select(date);
    const el = box;
    if (!open || !el?.isConnected || calm()) return;
    const clip = el.querySelector('.clip');
    const after = clip.style.height;
    if (`${before}px` === after) return;
    clip.style.height = `${before}px`;
    void el.offsetHeight;
    el.classList.add('anim');
    clip.style.height = after;
    timer = setTimeout(() => el.classList.remove('anim'), ANIM_MS);
  }
  // 좌우 주·달 넘김: 새 달력이 넘긴 쪽에서 들어온다. .grid의 transform은 접힘 위치라 .clip을 움직인다.
  function step(k) {
    const before = box;
    move(open ? monthStep(selected(), k, today()) : addDays(selected(), 7 * k));
    if (box === before || !box.isConnected) return;
    const still = calm();
    box.querySelector('.clip').animate(
      [{ opacity: 0, ...(!still && { transform: `translateX(${24 * k}px)` }) }, { opacity: 1, ...(!still && { transform: 'none' }) }],
      { duration: still ? FADE_MS : SLIDE_MS, easing: EASE });
  }

  /* ---------- 끌기 ---------- */
  function onMove(e) {
    const g = gesture;
    if (!g || e.pointerId !== g.id) return;
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) return end(e, true);
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    g.samples.push([e.timeStamp, e.clientY]);
    if (!g.axis) {
      g.axis = axisOf(dx, dy);
      if (!g.axis) return;
      try { g.el.setPointerCapture(g.id); } catch { /* 이미 끝난 포인터 */ }
      holdEnd();
      hidePeek();
      if (g.axis === 'y') {
        clearTimeout(timer);
        fix(g.el);
        g.el.classList.remove('open', 'anim');
        g.el.classList.add('drag');
      }
    }
    if (g.axis === 'y') {
      g.p = dragProgress(g.wasOpen ? 1 : 0, dy, g.el.grid_.weeks);
      apply(g.el, g.p);
    }
  }
  function end(e, cancelled) {
    const g = gesture;
    if (!g || e.pointerId !== g.id) return;
    gesture = null;
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onCancel);
    g.el.dragged = !!g.axis;
    setTimeout(() => { g.el.dragged = false; onIdle(); }); // 뒤따르는 click은 무시한다
    if (cancelled) {
      if (g.axis === 'y') setOpen(g.wasOpen);
      return;
    }
    if (g.axis === 'y') {
      // 마지막 0.1초의 속도
      const recent = g.samples.filter(([t]) => e.timeStamp - t <= 100);
      const [t0, y0] = recent[0] ?? [e.timeStamp, e.clientY];
      const velocity = e.timeStamp > t0 ? (e.clientY - y0) / (e.timeStamp - t0) : 0;
      setOpen(releaseOpen(g.wasOpen, g.p, velocity));
    } else if (g.axis === 'x') {
      const dx = e.clientX - g.x;
      if (Math.abs(dx) >= SWIPE) step(dx < 0 ? 1 : -1);
    }
  }
  const onUp = (e) => end(e, false);
  const onCancel = (e) => end(e, true);
  function onDown(e) {
    if (gesture || !e.isPrimary || e.button !== 0) return;
    const el = e.currentTarget;
    el.dragged = false;
    gesture = { el, id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, wasOpen: open, p: open ? 1 : 0, samples: [[e.timeStamp, e.clientY]] };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onCancel);
  }

  function onKey(e) {
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      box.querySelector('.grip').focus({ preventScroll: true });
      return;
    }
    if (!e.target.closest('.grid') || e.ctrlKey || e.metaKey || e.altKey) return;
    const next = keyTarget(selected(), e.key, open, today());
    if (!next) return;
    e.preventDefault();
    move(next);
    box.querySelector(`[data-k="wk-${next}"]`)?.focus({ preventScroll: true });
  }

  /* ---------- 미리보기(PC 마우스 올리기, 폰 길게 누르기) ---------- */
  let pop = null;        // body에 붙는 말풍선 하나(달력 안은 transform·overflow라 잘린다)
  let hoverTimer;
  let hold = null;

  function hidePeek() {
    clearTimeout(hoverTimer);
    const was = pop && !pop.hidden;
    if (pop) { pop.hidden = true; pop.owner_ = null; }
    if (was) setTimeout(onIdle); // 보는 동안 미뤄 둔 새로고침
    removeEventListener('pointerdown', onAnyDown, true);
    removeEventListener('scroll', hidePeek, true);
    removeEventListener('resize', hidePeek);
  }
  function onAnyDown(e) { if (!pop?.contains(e.target)) hidePeek(); }

  function showPeek(button, touch) {
    const info = button.peek_?.();
    if (!info || (!touch && info.rows.length === 0)) return hidePeek();
    if (!pop) {
      pop = h('div.peek', { role: 'tooltip', id: 'cal-peek' });
      pop.hidden = true;
      document.body.append(pop);
    }
    const rows = info.rows.slice(0, PEEK_ROWS);
    const more = info.rows.length - rows.length;
    pop.replaceChildren(
      h('div.pk-h', {}, h('b', {}, info.title), info.counts && h('small', {}, info.counts)),
      rows.length
        ? h('ul', {}, rows.map((r) => h('li', {}, h(`i.${r.mark}`), r.time && h('time', {}, r.time), h('span', {}, r.text), r.sub && h('small', {}, r.sub))))
        : h('p', {}, '할 일·일정이 없어요'),
      more > 0 && h('p.pk-more', {}, `외 ${more}건`));
    pop.owner_ = button;
    pop.touch_ = touch;
    pop.hidden = false;
    // 날짜 칸 아래(공간이 없으면 위), 화면 밖으로 나가지 않게
    const r = button.getBoundingClientRect();
    const w = pop.offsetWidth;
    const ph = pop.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    const below = r.bottom + 6 + ph <= innerHeight - 8;
    pop.style.left = `${left}px`;
    pop.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - 6 - ph)}px`;
    button.setAttribute('aria-describedby', 'cal-peek');
    addEventListener('scroll', hidePeek, true);
    addEventListener('resize', hidePeek);
    if (touch) setTimeout(() => addEventListener('pointerdown', onAnyDown, true));
  }

  function onOver(e) {
    if (e.pointerType !== 'mouse' || gesture) return; // 마우스만(터치는 길게 누르기)
    const b = e.target.closest?.('.grid button');
    if (!b || b.inert || pop?.owner_ === b) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { if (b.isConnected && !gesture) showPeek(b, false); }, pop && !pop.hidden ? 0 : HOVER_MS);
  }
  function onOut(e) {
    if (e.pointerType !== 'mouse') return;
    const b = e.target.closest?.('.grid button');
    if (b && b.contains(e.relatedTarget)) return;
    clearTimeout(hoverTimer);
    if (!e.relatedTarget?.closest?.('.grid button')) hidePeek();
  }

  function holdMove(e) {
    if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) holdEnd();
  }
  function holdEnd() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold = null;
    removeEventListener('pointermove', holdMove);
    removeEventListener('pointerup', holdEnd);
    removeEventListener('pointercancel', holdEnd);
  }
  function holdStart(e, el) {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    const b = e.target.closest?.('.grid button');
    if (!b || b.inert) return;
    holdEnd();
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      holdEnd();
      if (!b.isConnected || gesture?.axis) return;
      el.peeked = true; // 손을 떼며 생기는 click은 날짜 선택으로 치지 않는다
      try { navigator.vibrate?.(8); } catch { /* 진동 없는 기기 */ }
      showPeek(b, true);
    }, HOLD_MS) };
    addEventListener('pointermove', holdMove);
    addEventListener('pointerup', holdEnd);
    addEventListener('pointercancel', holdEnd);
  }

  function render(describe) {
    const date = selected();
    const grid = monthGrid(date);
    const month = parts(date).m;
    hidePeek();
    holdEnd();
    const el = h('div.weekbox.rule', {
      onpointerdown: (e) => { el.peeked = false; holdStart(e, el); onDown(e); },
      onpointerover: onOver, onpointerout: onOut, onkeydown: onKey,
      oncontextmenu: (e) => { if (e.target.closest('.grid button')) e.preventDefault(); },
    },
      h('div.dow', { 'aria-hidden': 'true' }, [...DAYS].map((d) => h('span', {}, d))),
      h('div.clip', {}, h('div.grid', {}, grid.dates.map((day) => {
        const info = describe(day);
        const state = `${day === date ? '.on' : ''}${day === today() ? '.today' : ''}${info.holiday ? '.hol' : ''}${parts(day).m === month ? '' : '.out'}`;
        const button = h(`button${state}`, {
          type: 'button', 'data-k': `wk-${day}`, 'aria-pressed': String(day === date),
          onclick: () => { if (el.peeked) { el.peeked = false; return; } if (!el.dragged) { hidePeek(); select(day); } },
        }, h('b', {}, String(parts(day).d)),
        // 둘째 줄: 접힘은 점, 펼침은 공휴일 이름
        h(`span.second${info.name ? '' : '.bare'}`, {}, h(`u${info.late ? '.lt' : info.has ? '' : '.no'}`), h('span.nm', {}, info.name)),
        h('span.mk', {}, info.marks.map((m) => h(`i.${m}`))));
        button.labels_ = [info.label, info.openLabel];
        button.peek_ = info.peek;
        return button;
      }))),
      h('div.more-rows', {}, h('div', {},
        h('div.legend', {}, LEGEND.map(([m, label]) => h('span', {}, h(`i.${m}`), label))),
        !hasHolidayData(parts(date).y) && h('div.help', {},`${parts(date).y}년 공휴일 정보가 아직 없어요`))),
      h('button.grip', { type: 'button', 'data-k': 'cal-grip', onclick: () => { if (!el.dragged) setOpen(!open); } }, h('i')));
    el.grid_ = grid;
    box = el;
    clearTimeout(timer);
    settle(el);
    return el;
  }

  return { render, step, isOpen: () => open, busy: () => !!gesture || !!hold || (pop != null && !pop.hidden && !!pop.touch_) };
}
