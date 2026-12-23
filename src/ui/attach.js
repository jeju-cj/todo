// 첨부 영역, 사진 크게 보기, 파일 메뉴. design/ATTACH.md
import { ACCEPT, isPhoto, kindText, MAX_COUNT, sizeText } from '../core/attach.js';
import { h, icon, replace } from './dom.js';
import { monthDay, clock } from './format.js';
import { localDate } from '../core/dates.js';
import { closeSheet, openSheet } from './motion.js';

export function createAttachUi({ store, sync, extras, files, render, changed, toast, $ }) {
  // 올리기 상태: '' | 'up' | 'wait' | 'fail'
  function stateOf(att) {
    if (extras.isUploading(att.id)) return 'up';
    const s = store.fileState(att.id);
    if (!s) return '';
    return s === 'fail' ? 'fail' : 'wait';
  }
  const retry = (att) => () => {
    store.setFileState(att.id, 'wait');
    extras.clearError(att.id);
    sync.sync();
    render();
  };

  // 넣다가 생긴 오류는 알림으로 띄운다.
  function add(onFiles, list) {
    const failed = (error) => { console.error(error); toast(`파일을 넣지 못했어요: ${error?.message || error?.name || '알 수 없는 오류'}`); };
    try { Promise.resolve(onFiles(list)).catch(failed); } catch (error) { failed(error); }
  }
  function picker(key, label, iconName, props, onFiles, disabled) {
    const input = h('input', { type: 'file', ...props, hidden: true, 'data-k': `${key}-input`, onchange: (e) => { const list = [...e.target.files]; e.target.value = ''; if (list.length) add(onFiles, list); } });
    return [h('button.ib', { type: 'button', 'aria-label': label, title: label, 'data-k': key, disabled, onclick: () => input.click() }, icon(iconName)), input];
  }
  const pickers = (onFiles, disabled, pc) => (pc
    ? picker('at-file', '파일 선택', 'clip', { multiple: true, accept: ACCEPT }, onFiles, disabled)
    : [picker('at-camera', '사진 촬영', 'camera', { accept: 'image/*', capture: 'environment' }, onFiles, disabled),
      picker('at-gallery', '갤러리', 'image', { accept: 'image/*', multiple: true }, onFiles, disabled),
      picker('at-file', '파일 선택', 'clip', { multiple: true, accept: ACCEPT }, onFiles, disabled)]);

  function thumb(att, list, o) {
    const img = h('img', { alt: att.name, src: files.cached(att.id) });
    const off = h('span.no-file', {}, icon('off'));
    const state = stateOf(att);
    const box = h('div.th', {},
      h('button.th-open', { type: 'button', 'aria-label': `${att.name} 크게 보기`, 'data-k': `th-${att.id}`, onclick: () => (state === 'fail' ? retry(att)() : view(att, list, o)) }, img),
      state && h('span.ov', {}, state === 'up' ? ['올리는 중', h('span.pb')] : state === 'wait' ? [icon('off'), '대기 중'] : [icon('warn'), '실패', h('br'), '다시 시도']),
      h('button.rm', { type: 'button', 'aria-label': `${att.name} 삭제`, 'data-k': `rm-${att.id}`, onclick: () => o.onRemove(att) }, h('span', {}, icon('x'))));
    if (!files.cached(att.id)) {
      files.url(att).then((url) => { if (url) img.src = url; else box.append(off); }).catch(() => box.append(off));
    }
    return box;
  }

  // 메모 본문 사진. o: { list, onRemove, onDiscard, canDiscard(att) }
  function photo(att, o) {
    const img = h('img', { alt: '본문 사진', src: files.cached(att.id) });
    const state = stateOf(att);
    const box = h('div.ph', {},
      h('button.ph-open', { type: 'button', 'aria-label': '사진 크게 보기', 'data-k': `ph-${att.id}`, onclick: () => (state === 'fail' ? retry(att)() : view(att, o.list, o)) }, img),
      state && h('span.ov', {}, state === 'up' ? ['올리는 중', h('span.pb')] : state === 'wait' ? [icon('off'), '대기 중'] : [icon('warn'), '실패', h('br'), '다시 시도']),
      o.canDiscard(att) && h('button.rm', { type: 'button', 'aria-label': '사진 삭제', 'data-k': `phx-${att.id}`, onclick: () => o.onRemove(att) }, h('span', {}, icon('x'))));
    if (!files.cached(att.id)) {
      const off = () => { box.classList.add('none'); box.append(h('span.no-file', {}, icon('off'))); };
      files.url(att).then((url) => { if (url) img.src = url; else off(); }).catch(off);
    }
    return box;
  }

  function fileRow(att, o) {
    const state = stateOf(att);
    const base = `${kindText(att.name)}, ${sizeText(att.size)}`;
    const sub = state === 'up' ? `${base}, 올리는 중` : state === 'wait' ? '연결되면 올립니다'
      : state === 'fail' ? `올리지 못했어요${extras.errorOf(att.id) ? `: ${extras.errorOf(att.id)}` : ''}. 파일은 이 기기에 있어요` : base;
    return h('div.file', {}, icon('doc'),
      h('button.n', { type: 'button', 'data-k': `file-${att.id}`, onclick: () => menu(att, o) },
        h('b', {}, att.name), h(`small${state === 'fail' ? '.red' : ''}`, {}, sub)),
      state === 'fail'
        ? h('button.act', { type: 'button', onclick: retry(att) }, '다시 시도')
        : h('button.ib', { type: 'button', 'aria-label': `${att.name} 삭제`, 'data-k': `rm-${att.id}`, onclick: () => o.onRemove(att) }, icon('x')),
      state === 'up' && h('span.prog'));
  }

  // o: { list, onAdd(files), onRemove(att), messages, removed:[{att,undo}], pc, pickers, label }
  function area(o) {
    const list = o.list;
    const photos = list.filter(isPhoto);
    const full = list.length >= MAX_COUNT;
    return h('div.att', {},
      o.label !== false && h('div.lab', {}, h('span', {}, '첨부'), list.length > 0 && h('span', {}, `${list.length} / ${MAX_COUNT}`)),
      photos.length > 0 && h('div.thumbs', {}, photos.map((a) => thumb(a, photos, o))),
      list.filter((a) => !isPhoto(a)).map((a) => fileRow(a, o)),
      (o.removed ?? []).map((r) => h('div.file.gone', {}, icon('doc'), h('span.n', {}, h('small', {}, `${r.att.name} 삭제, 저장하면 반영`)),
        h('button.act', { type: 'button', onclick: r.undo }, '되돌리기'))),
      (o.messages ?? []).map((m) => h('div.msg.red', { role: 'alert' }, m)),
      full && o.pickers !== false && h('div.msg', {}, '5개까지 넣을 수 있어요. 하나를 지우면 추가할 수 있어요'),
      o.pc && o.pickers !== false && dropZone(o, full),
      o.pickers !== false && h('div.att-add', {}, pickers(o.onAdd, full, o.pc)));
  }
  function dropZone(o, full) {
    const idle = '파일을 끌어다 놓거나 붙여넣기 (Ctrl+V)';
    const zone = h('div.drop', {
      ondragover: (e) => { e.preventDefault(); if (full) return; zone.classList.add('over'); zone.textContent = '여기에 놓으면 첨부됩니다'; },
      ondragleave: () => { zone.classList.remove('over'); zone.textContent = idle; },
      ondrop: (e) => { e.preventDefault(); e.stopPropagation(); if (!full && e.dataTransfer.files.length) add(o.onAdd, [...e.dataTransfer.files]); },
    }, idle);
    return zone;
  }

  /* 화면을 덮는 것: 사진 보기, 아래 메뉴 */
  let closeOver = null;
  function close() {
    if (!closeOver) return;
    closeOver = null;
    const shade = $('over').firstElementChild;
    if (shade?.classList.contains('shade')) closeSheet(shade);
    replace($('over'));
    changed();
  }
  function open(content) {
    const fresh = !closeOver;
    closeOver = close;
    replace($('over'), content);
    content.querySelectorAll('input').forEach((i) => { i.dataset.init = i.value; });
    if (fresh && content.classList.contains('shade')) openSheet(content);
    changed();
  }

  // 아래 메뉴. rows: [{key, icon, label, red, disabled, submenu, onclick}]
  // submenu: 닫지 않고 다음 메뉴로 바로 갈아 끼운다(다시 올라오지 않게).
  function sheetMenu(title, note, rows, extra) {
    open(h('div.shade.bottom', { onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      h('div.menu', { role: 'dialog', 'aria-label': title },
        h('h4', {}, title), note && h('p', {}, note), extra,
        rows.map((r) => h(`button${r.red ? '.red' : ''}${r.sel ? '.sel' : ''}`, {
          type: 'button', 'data-k': r.key, disabled: r.disabled, 'aria-current': r.sel ? 'true' : undefined,
          onclick: () => { if (!r.submenu) close(); r.onclick(); },
        }, r.icon && icon(r.icon), r.label, r.count !== undefined && h('small', {}, String(r.count)))))));
  }

  // 가운데 확인 창. lines: 문단 목록
  function confirm(title, lines, yes, onYes, danger = false) {
    open(h('div.shade.mid', { onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      h('div.dlg', { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title },
        h('h4', {}, title), lines.map((line) => h('p', {}, line)),
        h('div.two', {},
          h('button.btn', { type: 'button', 'data-k': 'dlg-no', onclick: close }, '취소'),
          h(`button.btn.fill${danger ? '.danger' : ''}`, { type: 'button', 'data-k': 'dlg-yes', onclick: () => { close(); onYes(); } }, yes)))));
  }

  async function menu(att, o) {
    const here = files.canFetch() || !!(await files.get(att).catch(() => null));
    sheetMenu(att.name, here ? `${kindText(att.name)}, ${sizeText(att.size)}` : '이 기기에 없는 파일이에요. 연결되면 열 수 있어요', [
      { key: 'fm-open', icon: 'open', label: '열기', disabled: !here, onclick: () => files.run('open', att) },
      { key: 'fm-share', icon: 'share', label: '공유', disabled: !here, onclick: () => files.run('share', att) },
      { key: 'fm-save', icon: 'down', label: '내려받기', disabled: !here, onclick: () => files.run('save', att) },
      { key: 'fm-del', icon: 'trash', label: '삭제', red: true, onclick: () => o.onDiscard(att) },
    ]);
  }

  function view(att, list, o) {
    let index = list.findIndex((a) => a.id === att.id);
    const draw = () => {
      const a = list[index];
      const img = h('img', { alt: a.name, src: files.cached(a.id) });
      if (!files.cached(a.id)) files.url(a).then((url) => { if (url) img.src = url; }).catch(() => {});
      let from = null;
      const move = (k) => { const next = index + k; if (next >= 0 && next < list.length) { index = next; draw(); } };
      const action = (key, name, label, onclick) => h('button', { type: 'button', 'data-k': key, onclick }, icon(name), label);
      open(h('div.viewer', {
        role: 'dialog', 'aria-label': a.name,
        onkeydown: (e) => { if (e.key === 'ArrowLeft') move(-1); if (e.key === 'ArrowRight') move(1); },
      },
      h('div.top', {}, h('button.ib', { type: 'button', 'aria-label': '닫기', 'data-k': 'v-close', onclick: close }, icon('x')),
        h('span', {}, `${index + 1} / ${list.length}`), h('span.ib')),
      h('div.pic', {
        onpointerdown: (e) => { from = e.isPrimary ? e.clientX : null; },
        onpointerup: (e) => { if (from !== null && Math.abs(e.clientX - from) > 50) move(e.clientX < from ? 1 : -1); from = null; },
      }, img),
      h('div.cap', {}, `${a.name}, ${sizeText(a.size)}, ${monthDay(localDate(new Date(a.addedAt)))} ${clock(a.addedAt)}`),
      h('div.acts', {}, action('v-share', 'share', '공유', () => files.run('share', a)),
        action('v-save', 'down', '내려받기', () => files.run('save', a)),
        (o.canDiscard?.(a) ?? true) && action('v-del', 'trash', '삭제', () => { close(); o.onDiscard(a); }))));
    };
    draw();
  }

  return { area, photo, stateOf, sheetMenu, confirm, close, isOpen: () => !!closeOver };
}
