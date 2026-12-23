// 색상 테마와 화면 모드(기기별). 첫 그림 전에 적용해야 해서 모듈이 아닌 일반 스크립트다(design/THEME.md).
// 색 값은 styles.css의 [data-theme]·[data-dark]에만 둔다.
(() => {
  const KEY = 'jejucj.todo.theme';
  const THEMES = [['base', '기본'], ['forest', '숲'], ['sea', '바다'], ['paper', '종이'], ['plum', '자두'], ['gyul', '귤']];
  const MODES = [['auto', '자동'], ['light', '밝게'], ['dark', '어둡게']];
  const system = matchMedia('(prefers-color-scheme: dark)');
  const pick = (list, key) => (list.some(([k]) => k === key) ? key : list[0][0]);
  const clean = (value) => ({ theme: pick(THEMES, value?.theme), mode: pick(MODES, value?.mode) });

  function read() {
    try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return clean(null); }
  }
  function paint(el, { theme, mode }) {
    el.setAttribute('data-theme', theme);
    el.toggleAttribute('data-dark', mode === 'dark' || (mode === 'auto' && system.matches));
  }
  function apply() {
    const root = document.documentElement;
    paint(root, read());
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (bg) for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', bg);
  }
  // 저장하지 못하면 예외를 그대로 낸다.
  function write(value) {
    localStorage.setItem(KEY, JSON.stringify(clean(value)));
    apply();
  }

  system.addEventListener('change', apply);
  addEventListener('storage', apply);
  globalThis.todoTheme = { KEY, THEMES, MODES, read, write, paint, apply };
  apply();
})();
