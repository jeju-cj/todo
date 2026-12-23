import { localDate } from '../core/dates.js';
import { quoteFor } from '../core/quotes.js';
import { ADD_HASH, FADE_MS, FADE_QUICK_MS, SEEN_KEY, shouldSplash, SPLASH_MS } from '../core/splash.js';
import { h } from './dom.js';

export function startSplash({ quoteOn }) {
  let seen = false;
  try {
    seen = !!sessionStorage.getItem(SEEN_KEY);
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch { /* 저장을 막은 브라우저 */ }
  const hash = location.hash;
  if (hash === ADD_HASH) history.replaceState(history.state, '', location.pathname + location.search);
  const navType = performance.getEntriesByType('navigation')[0]?.type;
  if (!shouldSplash({ quoteOn, seen, hash, navType })) return;

  const q = quoteFor(localDate());
  let timer;
  let fading = false;
  const remove = () => {
    clearTimeout(timer);
    el.remove();
    removeEventListener('keydown', onKey, true);
    removeEventListener('todo:add', remove);
  };
  // 사라지는 동안에도 누름을 받아 아래 화면에 전달되지 않게 한다.
  const done = (quick) => {
    if (fading) return;
    fading = true;
    clearTimeout(timer);
    const ms = quick ? FADE_QUICK_MS : FADE_MS;
    el.style.transitionDuration = `${ms}ms`;
    el.classList.add('out');
    timer = setTimeout(remove, ms);
  };
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    done(true);
  };
  const el = h('button', { type: 'button', 'aria-label': `오늘의 한마디. ${q.text}. 누르면 넘어갑니다`, onclick: () => done(true) },
    h('span', {},
      h('b', {}, q.text.split(/(?<=,) /).map((part) => h('i', {}, part))),
      q.source && h('small', {}, q.source)));
  el.id = 'splash';
  document.body.append(el);
  el.focus({ preventScroll: true });
  addEventListener('keydown', onKey, true);
  // 안드로이드 앱 1.2의 위젯 +는 주소 표시가 없어, 새 할 일 신호가 오면 바로 걷는다.
  addEventListener('todo:add', remove);
  timer = setTimeout(() => done(false), SPLASH_MS);
}
