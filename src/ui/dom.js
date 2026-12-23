// 사용자 값은 문자열 자식(텍스트 노드)으로만 넣는다. innerHTML은 쓰지 않는다.
const SVG = 'http://www.w3.org/2000/svg';

export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name);
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}

// index.html의 <symbol> 아이콘
export function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

// 다시 그려도 초점·커서·가로 스크롤을 유지한다(data-k로 같은 요소를 찾는다).
export function replace(root, ...children) {
  const active = root.contains(document.activeElement) ? document.activeElement : null;
  const key = active?.dataset.k;
  let range = null;
  try { if (active?.selectionStart != null) range = [active.selectionStart, active.selectionEnd]; } catch { /* date 입력 */ }
  const left = root.querySelector('.filter')?.scrollLeft;
  root.replaceChildren(...children.flat(Infinity).filter(Boolean));
  const strip = root.querySelector('.filter');
  if (strip && left) strip.scrollLeft = left;
  if (!key) return;
  const next = root.querySelector(`[data-k="${CSS.escape(key)}"]`);
  next?.focus({ preventScroll: true });
  if (next && range) try { next.setSelectionRange(...range); } catch { /* date 입력 */ }
}
