// 화면 움직임. design/MOTION.md. 상태는 먼저 바꾸고, 움직임은 그 위에 얹는 장식이다.
// replace()가 매번 새 노드를 만들므로 사용자 동작 직후에 element.animate()를 한 번만 건다.
export const EASE = 'cubic-bezier(.32,.72,0,1)';
const POP = 'cubic-bezier(.34,1.45,.64,1)';
export const CHECK_HOLD = 450; // 체크를 보여 준 뒤 줄을 옮긴다
export const SHEET_GAP = 260;  // 시트가 거의 내려간 뒤 목록을 움직인다

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const desktop = () => matchMedia('(min-width: 760px)').matches;
const wide = () => matchMedia('(min-width: 1100px)').matches;
const $ = (id) => document.getElementById(id);

const FADE_IN = [{ opacity: 0 }, { opacity: 1 }];
const FADE_OUT = [{ opacity: 1 }, { opacity: 0 }];

// fade: 움직임 줄임 설정일 때 대신 쓰는 120ms 페이드. 없으면 아무것도 하지 않는다.
function play(el, frames, duration, { easing = EASE, fade, ...options } = {}) {
  if (!el?.animate) return null;
  if (calm()) return fade ? el.animate(fade, { ...options, duration: 120 }) : null;
  return el.animate(frames, { duration, easing, ...options });
}
const after = (animation, fn) => (animation ? animation.finished.then(fn, () => {}) : fn());
const stop = (el) => el?.getAnimations?.().forEach((a) => a.cancel());
const y = (px) => ({ transform: `translateY(${px})` });
const x = (px) => ({ transform: `translateX(${px})` });

/* ---------- 시트와 아래 메뉴 ---------- */
const isMenu = (shade) => shade.classList.contains('bottom');
const scrim = (shade, frames, duration, options) => play(shade, frames, duration, { easing: 'ease-out', pseudoElement: '::before', ...options });
const POPUP = [{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }];

// elapsed: 여는 도중에 다시 그려졌으면 이어서 움직인다.
export function openSheet(shade, elapsed = 0) {
  if (!shade) return;
  const menu = isMenu(shade);
  [...$('ghost').children].forEach((old) => { if (isMenu(old) === menu) old.remove(); });
  const panel = shade.firstElementChild;
  let list;
  if (calm()) list = [play(shade, [], 0, { fade: FADE_IN })];
  else if (desktop()) list = [play(panel, POPUP, 220), scrim(shade, FADE_IN, 220)];
  else list = [play(panel, [y('100%'), y('0')], menu ? 320 : 420), scrim(shade, FADE_IN, 250)];
  if (elapsed) list.forEach((a) => { if (a) a.currentTime = elapsed; });
}

let dragged = 0; // 끌어서 닫을 때 놓은 위치
// 화면에서는 바로 빼고, 닫히는 모양만 따로 남긴다(누를 수 없다).
export function closeSheet(shade) {
  const from = dragged;
  dragged = 0;
  if (!shade) return;
  const panel = shade.firstElementChild;
  const scroller = shade.querySelector('.body') ?? panel;
  const top = scroller.scrollTop;
  stop(shade);
  stop(panel);
  panel.style.transform = '';
  shade.inert = true;
  $('ghost').append(shade);
  scroller.scrollTop = top;
  const hold = { fill: 'forwards' };
  let last;
  if (calm()) last = play(shade, [], 0, { fade: FADE_OUT, ...hold });
  else if (desktop()) {
    scrim(shade, FADE_OUT, 200, hold);
    last = play(panel, [...POPUP].reverse(), 200, hold);
  } else {
    scrim(shade, FADE_OUT, isMenu(shade) ? 240 : 280, hold);
    last = play(panel, [y(`${from}px`), y('100%')], isMenu(shade) ? 240 : 300, hold);
  }
  after(last, () => shade.remove());
}

// 손가락이 움직인 거리: 위로는 거의 안 가고, 입력한 것이 있으면 아래로도 저항만 준다.
export const resist = (dy, dirty) => (dy < 0 ? -Math.sqrt(-dy) : dirty ? Math.min(dy, Math.sqrt(dy) * 5) : dy);
export const shouldDismiss = (d, size, velocity, ratio) => d > size * ratio || (velocity > 0.5 && d > 20);
const speed = (samples, now) => {
  const recent = samples.filter(([t]) => now - t <= 100);
  if (recent.length < 2) return 0;
  const [t0, v0] = recent[0];
  const [t1, v1] = recent.at(-1);
  return t1 > t0 ? (v1 - v0) / (t1 - t0) : 0;
};

/* ---------- 끌기 ---------- */
let active = false;
export const dragging = () => active;
function track(e, { axis, onStart, onMove, onEnd }) {
  const start = { x: e.clientX, y: e.clientY };
  const id = e.pointerId;
  const target = e.target;
  const samples = [];
  let locked = false;
  const delta = (ev) => (axis === 'x' ? ev.clientX - start.x : ev.clientY - start.y);
  const move = (ev) => {
    if (ev.pointerId !== id) return;
    if (!locked) {
      const dx = Math.abs(ev.clientX - start.x);
      const dy = Math.abs(ev.clientY - start.y);
      if (Math.max(dx, dy) < 8) return;
      if ((axis === 'x') !== (dx > dy)) return end(ev, true);
      locked = true;
      active = true;
      try { target.setPointerCapture(id); } catch { /* 이미 끝난 포인터 */ }
      onStart?.();
    }
    samples.push([ev.timeStamp, delta(ev)]);
    onMove(delta(ev));
  };
  const end = (ev, cancelled) => {
    if (ev.pointerId !== id) return;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', cancel);
    if (!locked) return;
    active = false;
    // 끈 손을 뗀 자리의 버튼이 눌리지 않게
    const swallow = (click) => { click.stopPropagation(); click.preventDefault(); };
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, true));
    onEnd(delta(ev), speed(samples, ev.timeStamp), cancelled);
  };
  const up = (ev) => end(ev, false);
  const cancel = (ev) => end(ev, true);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', cancel);
}

// 시트 머리(버튼 제외)나 메뉴 제목을 잡고 아래로. 폰에서만.
const GRIP = 16; // 손잡이 높이. 여기서 시작하면 터치가 옆 버튼으로 보정돼도 끈다(그냥 누르면 버튼이 눌린다).
export function dragSheet(root, { dirty, close, idle }) {
  root.addEventListener('pointerdown', (e) => {
    if (desktop() || !e.isPrimary || e.button !== 0) return;
    const head = e.target.closest('.sh, .menu h4');
    const panel = head?.closest('.sheet, .menu');
    if (!panel) return;
    if (e.target.closest('button, input, textarea, label') && e.clientY - panel.getBoundingClientRect().top > GRIP) return;
    let d = 0;
    track(e, {
      axis: 'y',
      onStart: () => stop(panel),
      onMove: (dy) => { d = resist(dy, dirty()); panel.style.transform = `translateY(${d}px)`; },
      onEnd: (dy, velocity, cancelled) => {
        panel.style.transform = '';
        if (!cancelled && !dirty() && shouldDismiss(d, panel.offsetHeight, velocity, 0.3)) {
          dragged = d;
          close();
        } else play(panel, [y(`${d}px`), y('0')], 350);
        idle();
      },
    });
  });
}

/* ---------- 메모 편집: 밀어 들어오고 나가기 ---------- */
// 편집 아래에 깔리는 것. + 버튼은 감싼 칸이 아니라 버튼을 움직인다(고정 위치가 흐트러지지 않게).
const under = () => [$('main'), $('nav'), $('fab').firstElementChild].filter(Boolean);
const behind = (p) => x(`${-0.25 * innerWidth * (1 - p)}px`);
const shadow = (p) => ({ opacity: 0.12 * (1 - p) });

export function enterEditor(editor) {
  $('edghost').replaceChildren();
  $('edghost').classList.remove('on');
  if (wide()) return;
  if (desktop() || calm()) return void play(editor, FADE_IN, 150, { easing: 'ease-out', fade: FADE_IN });
  play(editor, [x('100%'), x('0px')], 380);
  under().forEach((el) => play(el, [x('0px'), behind(0)], 380));
  play($('dim'), [shadow(1), shadow(0)], 380);
}

let swiped = 0;
export function leaveEditor(editor) {
  const from = swiped;
  swiped = 0;
  if (wide()) return;
  if (desktop()) return void play($('main'), FADE_IN, 150, { easing: 'ease-out', fade: FADE_IN });
  const old = editor.firstElementChild;
  if (!old) return;
  const ghost = $('edghost');
  const body = old.querySelector('.edbody');
  const top = body?.scrollTop ?? 0;
  stop(editor);
  ghost.replaceChildren(old);
  ghost.classList.add('on');
  if (body) body.scrollTop = top;
  const p = from / innerWidth;
  if (!calm()) {
    under().forEach((el) => play(el, [behind(p), x('0px')], 320));
    play($('dim'), [shadow(p), shadow(1)], 320);
  }
  const out = play(ghost, [x(`${from}px`), x('100%')], 320, { fade: FADE_OUT, fill: 'forwards' });
  after(out, () => {
    if (ghost.firstElementChild !== old) return; // 그사이 다시 닫은 것이 있다
    stop(ghost);
    ghost.replaceChildren();
    ghost.classList.remove('on');
  });
}

// 왼쪽 40px에서 시작해 오른쪽으로 밀면 닫는다. 폰에서만.
export function swipeEditor(editor, { close, idle }) {
  editor.addEventListener('pointerdown', (e) => {
    if (desktop() || !e.isPrimary || e.button !== 0 || e.clientX - editor.getBoundingClientRect().left >= 40) return;
    let d = 0;
    const paint = (p) => {
      editor.style.transform = p === null ? '' : `translateX(${d}px)`;
      under().forEach((el) => { el.style.transform = p === null ? '' : behind(p).transform; });
      $('dim').style.opacity = p === null ? '' : String(shadow(p).opacity);
    };
    track(e, {
      axis: 'x',
      onStart: () => [editor, $('dim'), ...under()].forEach(stop),
      onMove: (dx) => { d = Math.max(0, dx); paint(d / innerWidth); },
      onEnd: (dx, velocity, cancelled) => {
        paint(null);
        if (!cancelled && shouldDismiss(d, innerWidth, velocity, 0.35)) {
          swiped = d;
          close();
        } else {
          play(editor, [x(`${d}px`), x('0px')], 280);
          under().forEach((el) => play(el, [behind(d / innerWidth), behind(0)], 280));
          play($('dim'), [shadow(d / innerWidth), shadow(0)], 280);
        }
        idle();
      },
    });
  });
}

/* ---------- 체크와 목록 ---------- */
export const popCheck = (el) => play(el, [{ transform: 'scale(.6)' }, { transform: 'scale(1)' }], 320, { easing: POP });
export const leaveRow = (el) => play(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-40px)' }], 200, { easing: 'ease-in', fill: 'forwards' });

const MOVING = '.row, .ev, h3, .more, .quote';
const keyOf = (el) => el.querySelector('[data-k]')?.dataset.k ?? el.dataset.k ?? `${el.tagName}:${el.textContent}`;
export const snapshot = (root) => new Map([...root.querySelectorAll(MOVING)].map((el) => [keyOf(el), el.getBoundingClientRect().top]));
// 다시 그리기 전 위치에서 새 위치로 미끄러진다. 화면 안의 20줄까지만.
export function flip(root, before) {
  if (calm()) return;
  let count = 0;
  for (const el of root.querySelectorAll(MOVING)) {
    const box = el.getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) continue;
    if (++count > 20) break;
    const was = before.get(keyOf(el));
    if (was === undefined) play(el, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], 300);
    else if (Math.abs(was - box.top) > 1) play(el, [y(`${was - box.top}px`), y('0')], 350);
  }
}

/* ---------- 탭과 토스트 ---------- */
export const enterScreen = (el) => play(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 180, { easing: 'ease-out' });
export const enterToast = (el) => play(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 280, { fade: FADE_IN });
export function leaveToast(box) {
  const el = box.querySelector('.toast:not(.leaving)');
  if (!el) return;
  el.classList.add('leaving');
  el.inert = true;
  after(play(el, FADE_OUT, 200, { easing: 'ease-out', fade: FADE_OUT, fill: 'forwards' }), () => el.remove());
}
