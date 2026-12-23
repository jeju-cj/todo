// 테마 변경 화면(design/THEME.md, v3_theme_picker.html). 고르는 동안은 이 화면 색만 바뀌고, '적용'해야 저장한다.
import { addDays, localDate, parts, weekday } from '../core/dates.js';
import { h, icon } from './dom.js';
import { dayName, DAYS } from './format.js';

const STEP = 78; // 견본 칸 64 + 간격 14
const MINI = { w: 360, h: 720 };

// 미리보기는 정해 둔 예시 글만 쓴다(실제 할 일은 넣지 않는다).
function miniature() {
  const today = localDate();
  const start = addDays(today, -weekday(today));
  const { y, m, d } = parts(today);
  const sample = (title, meta, done) => h(`div.m-row${done ? '.done' : ''}`, {},
    h('div', {}, h('b', {}, title), h('small', {}, meta)), h('i', {}, done && icon('check')));
  return h('div.m-phone', { 'aria-hidden': 'true' },
    h('div.m-hd', {}, h('span.m-num', {}, String(d)),
      h('div', {}, h('b', {}, `${dayName(today)}요일`), h('small', {}, `${y}년 ${m}월`)),
      h('span.m-ic', {}, icon('prev'), icon('next'), icon('print'), icon('gear'))),
    h('div.m-week', {}, [...DAYS].map((name, i) => {
      const date = addDays(start, i);
      return h(`span${date === today ? '.on' : ''}${i === 0 ? '.hol' : ''}`, {}, h('small', {}, name), h('b', {}, String(parts(date).d)));
    })),
    h('div.m-list', {},
      h('h6', {}, '오늘 일정'), h('div.m-ev', {}, h('time', {}, '14:00'), h('u'), h('b', {}, '거래처 B 방문')),
      h('h6.late', {}, '지난 마감'), sample('행사안 보내기', h('span.late', {}, '마감 지남')),
      h('h6', {}, '오늘 업무'), sample('행사 물량 확인', '거래처 C'), sample('견적서 회신', '거래처 B', true),
      h('h6', {}, '오늘 생활'), sample('택배 보내기', '오늘')),
    h('span.m-fab', {}, icon('plus')),
    h('div.m-tabs', {}, [['today', '오늘'], ['work', '업무'], ['life', '생활'], ['note', '메모']]
      .map(([name, label], i) => h(`span${i ? '' : '.on'}`, {}, icon(name), label))));
}

// onCancel·onApply는 화면을 닫는 쪽(app.js)이 처리한다.
export function createThemePicker({ root, onCancel, onApply }) {
  const theme = globalThis.todoTheme;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let draft = null; // 열려 있는 동안만
  let view = null;

  function paint() {
    theme.paint(root, draft);
    const dark = root.hasAttribute('data-dark');
    view.swatches.forEach((b, i) => {
      const on = theme.THEMES[i][0] === draft.theme;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
      b.firstChild.toggleAttribute('data-dark', dark);
    });
    view.modes.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === draft.mode)));
    view.name.textContent = theme.THEMES[index()][1];
  }
  const index = () => theme.THEMES.findIndex(([k]) => k === draft.theme);

  function go(i, smooth = true) {
    const n = Math.max(0, Math.min(theme.THEMES.length - 1, i));
    const still = Math.abs(view.strip.scrollLeft - n * STEP) <= 1;
    view.goal = smooth && !still ? n : null;
    draft.theme = theme.THEMES[n][0];
    paint();
    view.strip.scrollTo({ left: n * STEP, behavior: smooth ? 'smooth' : 'instant' });
  }

  function build() {
    const swatches = theme.THEMES.map(([key, name], i) => h('button.tp-sw', {
      type: 'button', role: 'radio', 'aria-label': name, onclick: () => { if (!view.moved) go(i); },
    }, h('i', { 'data-theme': key })));
    let drag = null;
    const strip = h('div.tp-strip', {
      role: 'radiogroup', 'aria-label': '테마',
      onscroll: () => {
        if (view.goal !== null) {
          if (Math.abs(strip.scrollLeft - view.goal * STEP) < 2) view.goal = null;
          return;
        }
        const next = theme.THEMES[Math.max(0, Math.min(theme.THEMES.length - 1, Math.round(strip.scrollLeft / STEP)))][0];
        if (next !== draft.theme) { draft.theme = next; paint(); }
      },
      // 손가락은 브라우저의 스크롤을 쓰고, 마우스만 직접 끈다.
      onpointerdown: (e) => {
        view.goal = null;
        view.moved = false;
        drag = e.pointerType === 'mouse' && e.button === 0 ? { x: e.clientX, left: strip.scrollLeft } : null;
      },
      onpointermove: (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        if (!view.moved && Math.abs(dx) <= 4) return;
        if (!view.moved) { view.moved = true; strip.classList.add('drag'); strip.setPointerCapture(e.pointerId); }
        strip.scrollLeft = drag.left - dx;
      },
      onpointerup: () => {
        drag = null;
        if (!strip.classList.contains('drag')) return;
        const to = Math.round(strip.scrollLeft / STEP);
        strip.classList.remove('drag');
        go(to);
      },
      onpointercancel: () => { drag = null; strip.classList.remove('drag'); },
    }, swatches);

    let from = null;
    const phone = miniature();
    const stage = h('div.tp-stage', {
      onpointerdown: (e) => { from = { x: e.clientX, y: e.clientY }; try { stage.setPointerCapture(e.pointerId); } catch { /* 끝난 포인터 */ } },
      onpointerup: (e) => {
        if (!from) return;
        const dx = e.clientX - from.x;
        const dy = e.clientY - from.y;
        from = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(index() + (dx < 0 ? 1 : -1));
      },
      onpointercancel: () => { from = null; },
    }, phone);

    const modes = theme.MODES.map(([key, name]) => h('button', {
      type: 'button', role: 'radio', 'data-mode': key, onclick: () => { draft.mode = key; paint(); },
    }, name));
    const name = h('div.tp-name', { 'aria-live': 'polite' });
    const panel = h('div.tp-panel', {},
      h('div.sh', {},
        h('button.tbtn', { type: 'button', onclick: onCancel }, '취소'), h('b', {}, '테마 변경'),
        h('button.tbtn.go', { type: 'button', onclick: () => onApply({ ...draft }) }, '적용')),
      stage,
      h('div.tp-modes', { role: 'radiogroup', 'aria-label': '화면 모드' }, modes),
      name,
      h('div.tp-reel', {}, strip, h('span.tp-ring')));
    const fit = new ResizeObserver(() => {
      if (!stage.clientHeight) return;
      const s = Math.max(0, Math.min((stage.clientHeight - 16) / MINI.h, (stage.clientWidth - 80) / MINI.w));
      phone.style.transform = `translateX(-50%) scale(${s})`;
    });
    fit.observe(stage);
    return { panel, strip, swatches, modes, name, fit, goal: null, moved: false };
  }

  const onKey = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    go(index() + step);
    view.swatches[index()].focus({ preventScroll: true });
  };
  root.addEventListener('keydown', onKey);
  system.addEventListener('change', () => { if (draft) paint(); });

  return {
    isOpen: () => !!draft,
    open() {
      if (draft) return;
      draft = theme.read();
      view = build();
      root.replaceChildren(view.panel);
      root.hidden = false;
      go(index(), false);
      view.swatches[index()].focus({ preventScroll: true });
    },
    close() {
      if (!draft) return;
      view.fit.disconnect();
      draft = view = null;
      root.hidden = true;
      root.replaceChildren();
    },
  };
}
