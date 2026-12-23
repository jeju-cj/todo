// 메모 목록·검색·편집. design/MEMO.md
import { isPhoto, liveAttachments } from '../core/attach.js';
import { alive, dueOf, openFirst } from '../core/filters.js';
import {
  aliveMemos, conflictCopy, createMemo, editMemo, isEmptyMemo, newestFirst, newMemoId, parseBody, previewOf,
  sameContent, searchMemos, serializeBody, shownDate, titleOf,
} from '../core/memos.js';
import { stampAfter } from '../core/items.js';
import { h, icon, replace } from './dom.js';
import { longDate, shortDate } from './format.js';

const NO_CLIENT = '거래처 없음';
const SAVE_MS = 1000;

export function createMemoUi(ctx) {
  const { ui, store, sync, $, attach, files, toast, guard } = ctx;
  let ed = null; // 편집 중: {id, exists, created, draft, base, dirty, failed, messages}
  let timer;

  const value = () => ({ title: ed.draft.title, body: serializeBody(ed.draft.lines), date: ed.draft.date, client: ed.draft.client });
  const record = () => (ed ? store.getMemo(ed.id) : null);
  const draftOf = (m) => ({ title: m.title ?? '', lines: parseBody(m.body), date: m.date ?? null, client: m.client ?? '' });

  /* ---------- 저장 ---------- */
  function persist(force = false) {
    clearTimeout(timer);
    if (!ed || (!ed.dirty && !force)) return true;
    try {
      let next;
      const current = record();
      if (!ed.exists) {
        if (!force && isEmptyMemo(value())) return true;
        next = createMemo(value(), { id: ed.id });
        ed.created = true;
      } else {
        if (!current || current.deleted) return true;
        // 편집하는 사이에 다른 기기의 내용이 들어왔으면 그 내용을 사본으로 남긴다.
        if (ed.base && current.updatedAt !== ed.base.updatedAt && !sameContent(current, ed.base) && !sameContent(current, value())) {
          store.putMemo(conflictCopy(current));
          toast('다른 기기에서 고친 내용은 "(충돌 사본)"으로 남겼어요');
        }
        next = editMemo(current, value());
      }
      store.putMemo(next);
      Object.assign(ed, { exists: true, dirty: false, failed: false, base: next });
      sync.schedule();
      return true;
    } catch (error) {
      console.error(error);
      ed.failed = true;
      return false;
    } finally {
      paintStatus();
    }
  }
  function changed() {
    ed.dirty = true;
    paintStatus();
    clearTimeout(timer);
    timer = setTimeout(persist, SAVE_MS);
  }

  function statusText() {
    if (ed.failed) return '저장 못 함, 다시 시도';
    if (ed.dirty) return '저장하는 중';
    if (!ed.exists) return '';
    if (!store.config().token || !navigator.onLine) return '이 기기에 저장됨';
    if (ed.id in store.box('memos').pending) return ['error', 'offline', 'auth'].includes(sync.status().kind) ? '이 기기에 저장됨' : '저장하는 중';
    return '저장됨';
  }
  function paintStatus() {
    const el = $('editor').querySelector('.ed-status');
    if (!el || !ed) return;
    el.textContent = statusText();
    el.classList.toggle('late', ed.failed);
  }

  /* ---------- 열고 닫기 ---------- */
  function open(id) {
    const memo = store.getMemo(id);
    if (!memo || memo.deleted) return;
    if (ed?.id !== id) {
      close(false);
      ed = { id, exists: true, created: false, draft: draftOf(memo), base: memo, dirty: false, messages: [] };
    }
    ctx.render();
  }
  function create(preset = {}) {
    close(false);
    ed = {
      id: newMemoId(), exists: false, created: true, dirty: false, messages: [], base: null,
      draft: { title: '', lines: parseBody(''), date: preset.date ?? null, client: preset.client ?? '' },
    };
    ctx.render();
    $('editor').querySelector('.ed-title')?.focus();
  }
  function close(render = true) {
    if (!ed) return;
    persist();
    // 새로 만들었다가 모두 비운 메모는 남기지 않는다.
    const m = record();
    if (ed.created && m && !m.deleted && isEmptyMemo(m)) {
      store.putMemo({ ...m, deleted: true, updatedAt: stampAfter(m, Date.now()) });
      sync.schedule();
    }
    ed = null;
    attach.close();
    if (render) ctx.render();
  }

  const remove = guard(() => {
    persist();
    const before = record();
    ed = null;
    if (before) {
      const after = { ...before, deleted: true, updatedAt: stampAfter(before, Date.now()) };
      store.putMemo(after);
      sync.schedule();
      toast('메모를 삭제했습니다', guard(() => {
        store.putMemo({ ...before, updatedAt: stampAfter(store.getMemo(before.id), Date.now()) });
        sync.schedule();
        toast('되돌렸습니다');
        ctx.render();
      }));
    }
    ctx.render();
  });

  /* ---------- 첨부(바로 반영) ---------- */
  async function addFiles(list) {
    if (!ed) return;
    const target = ed;
    if (!persist(!target.exists)) return;
    const memo = record();
    const added = await ctx.storeFiles(list, memo.id, liveAttachments(memo).length);
    if (ed === target) ed.messages = added.messages;
    if (added.attachments.length) {
      const current = store.getMemo(memo.id);
      const next = editMemo(current, { attachments: [...(current.attachments ?? []), ...added.attachments] });
      store.putMemo(next);
      if (ed === target) ed.base = next;
      sync.schedule();
    }
    renderEditor();
  }
  function discard(att) {
    const set = (deleted) => {
      const memo = record() ?? store.memos().find((m) => (m.attachments ?? []).some((a) => a.id === att.id));
      const next = editMemo(memo, { attachments: memo.attachments.map((a) => (a.id === att.id ? { ...a, deleted, at: Date.now() } : a)) });
      store.putMemo(next);
      if (ed?.id === next.id) ed.base = next;
      sync.schedule();
      ctx.render();
    };
    persist();
    set(true);
    toast(`${isPhoto(att) ? '사진을' : '파일을'} 삭제했습니다`, guard(() => { set(false); toast('되돌렸습니다'); }));
  }

  /* ---------- 편집 화면 ---------- */
  const lineInput = (i) => $('editor').querySelector(`[data-k="ln-${i}"]`);
  function focusLine(i, at) {
    const el = lineInput(i);
    if (!el) return;
    el.focus();
    el.setSelectionRange(at, at);
  }
  function fit(el) {
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }
  const lines = () => ed.draft.lines;

  function onLineInput(i, el) {
    const line = lines()[i];
    if (!el.value.includes('\n')) {
      // 글 줄 처음에 "- [ ] " 나 "## " 를 치면 체크·소제목이 된다.
      const typed = line.type === 'text' && /^(- \[[ xX]?\] |## )/.test(el.value) && parseBody(el.value.replace('- [] ', '- [ ] '))[0];
      if (typed) {
        lines()[i] = typed;
        changed();
        renderEditor();
        return focusLine(i, typed.text.length);
      }
      line.text = el.value;
      fit(el);
      return changed();
    }
    // 줄바꿈(엔터, 붙여넣기)은 줄을 나눈다.
    const [first, ...rest] = el.value.split('\n');
    if (line.type === 'check' && !first && rest.length === 1 && !rest[0]) {
      Object.assign(line, { type: 'text', done: false, text: '' });
      changed();
      renderEditor();
      return focusLine(i, 0);
    }
    line.text = first;
    const more = rest.map((t) => {
      const parsed = parseBody(t)[0];
      return parsed.type === 'text' && line.type === 'check' ? { type: 'check', done: false, text: t } : parsed;
    });
    lines().splice(i + 1, 0, ...more);
    changed();
    renderEditor();
    focusLine(i + more.length, rest.length === 1 ? 0 : more.at(-1).text.length);
  }
  function onLineKey(i, e) {
    if (e.key !== 'Backspace' || e.isComposing || e.target.selectionStart !== 0 || e.target.selectionEnd !== 0) return;
    const line = lines()[i];
    if (line.type !== 'text') {
      e.preventDefault();
      Object.assign(line, { type: 'text', done: false });
      changed();
      renderEditor();
      return focusLine(i, 0);
    }
    if (!i) return;
    e.preventDefault();
    const at = lines()[i - 1].text.length;
    lines()[i - 1].text += line.text;
    lines().splice(i, 1);
    changed();
    renderEditor();
    focusLine(i - 1, at);
  }
  // 도구줄: 커서가 있는 줄의 종류를 바꾼다.
  function toggleType(type) {
    const i = Math.min(ed.line ?? lines().length - 1, lines().length - 1);
    const line = lines()[i];
    Object.assign(line, { type: line.type === type ? 'text' : type, done: false });
    changed();
    renderEditor();
    focusLine(i, line.text.length);
  }

  function pickDate() {
    const set = (date) => () => { ed.draft.date = date; changed(); renderEditor(); };
    const today = ctx.today();
    const input = h('input.in', { type: 'date', 'aria-label': '날짜 선택', value: ed.draft.date ?? '', onchange: (e) => { attach.close(); set(e.target.value || null)(); } });
    attach.sheetMenu('날짜', null, [{ key: 'md-today', label: '오늘', onclick: set(today) }, { key: 'md-none', label: '없음', onclick: set(null) }], input);
  }
  function pickClient() {
    const set = (client) => { ed.draft.client = client; changed(); renderEditor(); };
    const clients = ctx.clients();
    const input = h('input.in', { type: 'text', 'aria-label': '거래처', placeholder: '거래처 이름', value: ed.draft.client, 'data-k': 'mc-input' });
    attach.sheetMenu('거래처', null, [
      { key: 'mc-ok', label: '이 이름으로 넣기', onclick: () => set(input.value.trim()) },
      ...clients.map((c) => ({ key: `mc-${c}`, label: c, onclick: () => set(c) })),
      { key: 'mc-none', label: NO_CLIENT, onclick: () => set('') },
    ], input);
  }
  const more = () => attach.sheetMenu(titleOf(value()), null, [
    { key: 'me-share', icon: 'share', label: '공유', onclick: async () => {
      const shared = await files.shareText(titleOf(value()), `${ed.draft.title ? `${ed.draft.title}\n\n` : ''}${value().body}`);
      if (!shared) toast('내용을 복사했습니다');
    } },
    { key: 'me-del', icon: 'trash', label: '삭제', red: true, onclick: remove },
  ]);
  function attachMenu() {
    const input = $('editor').querySelector.bind($('editor'));
    const click = (key) => () => input(`[data-k="${key}-input"]`)?.click();
    attach.sheetMenu('첨부', '사진과 PDF·문서, 파일당 10MB, 5개까지', [
      !ctx.desktop.matches && { key: 'am-camera', icon: 'camera', label: '사진 촬영', onclick: click('at-camera') },
      !ctx.desktop.matches && { key: 'am-gallery', icon: 'image', label: '갤러리', onclick: click('at-gallery') },
      { key: 'am-file', icon: 'clip', label: '파일 선택', onclick: click('at-file') },
    ].filter(Boolean));
  }
  const currentText = () => {
    const line = ed.draft.lines[ed.line];
    return line?.type === 'check' && line.text.trim() ? line.text.trim() : titleOf(value());
  };
  function makeTask() {
    if (!persist(!ed.exists)) return;
    ctx.openTaskFromMemo(record(), currentText());
  }

  function editor() {
    const memo = record();
    const atts = liveAttachments(memo);
    const d = ed.draft;
    const linked = memo ? alive(store.items()).filter((t) => t.memoId === memo.id) : [];
    const tool = (key, name, label, onclick, text) => h(`button${key === 'mt-make' ? '.make' : ''}`,
      { type: 'button', 'data-k': key, 'aria-label': label, onpointerdown: (e) => e.preventDefault(), onclick }, name && icon(name), text);
    return h('div.ed', {},
      h('div.edtop', {},
        h('button.back', { type: 'button', 'data-k': 'm-back', onclick: () => close() }, icon('prev'), '메모'),
        h(`button.ed-status${ed.failed ? '.late' : ''}`, { type: 'button', role: 'status', onclick: () => ed.failed && persist(true) }, statusText()),
        h('button.ib', { type: 'button', 'data-k': 'm-more', 'aria-label': '더보기', onclick: more }, icon('dots'))),
      h('div.edbody', {},
        h('textarea.ed-title', {
          rows: '1', 'data-k': 'm-title', 'aria-label': '제목', placeholder: '제목', value: d.title,
          oninput: (e) => { d.title = e.target.value.replace(/\n/g, ''); if (e.target.value !== d.title) { e.target.value = d.title; focusLine(0, 0); } fit(e.target); changed(); },
        }),
        h('div.meta', {},
          h('button', { type: 'button', 'data-k': 'm-date', onclick: pickDate }, icon('cal'), d.date ? longDate(d.date) : '날짜 없음'),
          h('button', { type: 'button', 'data-k': 'm-client', onclick: pickClient }, icon('work'), d.client || '거래처 없음')),
        d.lines.map((line, i) => h(`div.ln.${line.type}${line.done ? '.on' : ''}`, {},
          line.type === 'check' && h('button.box', {
            type: 'button', 'data-k': `cb-${i}`, 'aria-label': `${line.done ? '체크 해제' : '체크'}: ${line.text}`,
            onclick: () => { line.done = !line.done; changed(); renderEditor(); },
          }, h('i', {}, icon('check'))),
          h('textarea', {
            rows: '1', 'data-k': `ln-${i}`, 'aria-label': line.type === 'head' ? '소제목' : '내용', value: line.text,
            placeholder: d.lines.length === 1 && line.type === 'text' ? '내용을 적으세요' : '',
            onfocus: () => { ed.line = i; },
            oninput: (e) => onLineInput(i, e.target),
            onkeydown: (e) => onLineKey(i, e),
          }))),
        attach.area({ list: atts, label: false, pickers: false, onRemove: discard, onDiscard: discard, messages: ed.messages }),
        // 도구줄의 첨부 메뉴가 누를 파일 입력칸
        h('div.hidden-pickers', { hidden: true }, attach.area({ list: [], label: false, onAdd: addFiles, pc: ctx.desktop.matches })),
        linked.length > 0 && h('div.linked', {}, h('label', {}, '이 메모에서 만든 할 일'), h('div', {}, openFirst(linked).map((t) => ctx.row(t, { date: true, client: false }))))),
      h('div.tool', {},
        tool('mt-head', 'head', '소제목', () => toggleType('head'), '소제목'),
        tool('mt-check', 'list', '체크', () => toggleType('check'), '체크'),
        tool('mt-att', 'clip', '첨부', attachMenu),
        tool('mt-make', null, '할 일 만들기', makeTask, '할 일 만들기')));
  }

  function renderEditor() {
    const root = $('editor');
    const memo = record();
    if (ed && ed.exists && (!memo || memo.deleted)) ed = null;
    // 동기화로 바뀐 내용은 고치는 중이 아닐 때 다시 읽는다.
    if (ed && memo && !ed.dirty && ed.base?.updatedAt !== memo.updatedAt) Object.assign(ed, { draft: draftOf(memo), base: memo });
    root.classList.toggle('on', !!ed);
    const top = root.querySelector('.edbody')?.scrollTop ?? 0;
    if (ed) replace(root, editor());
    else replace(root, ui.view === '메모' && ctx.wide.matches && h('div.empty.small', {}, '메모를 고르면 여기에서 고칠 수 있습니다'));
    const body = root.querySelector('.edbody');
    if (!body) return;
    root.querySelectorAll('textarea').forEach(fit);
    body.scrollTop = top;
  }

  /* ---------- 목록 ---------- */
  const mark = (text, query) => {
    const i = query ? String(text).toLowerCase().indexOf(query.toLowerCase()) : -1;
    return i < 0 ? text : [text.slice(0, i), h('mark', {}, text.slice(i, i + query.length)), text.slice(i + query.length)];
  };
  function row(memo, query = '') {
    const atts = liveAttachments(memo);
    const photo = atts.find(isPhoto);
    const preview = previewOf(memo);
    const thumb = photo && h('span.pic', {}, icon('image'));
    if (photo) {
      const img = h('img', { alt: '', src: files.cached(photo.id) });
      if (files.cached(photo.id)) replace(thumb, img);
      else files.url(photo).then((url) => { if (url) { img.src = url; replace(thumb, img); } }).catch(() => {});
    }
    return h(`div.row.mrow${ed?.id === memo.id ? '.sel' : ''}`, {},
      h('button.tx', { type: 'button', 'data-k': `memo-${memo.id}`, onclick: () => open(memo.id) },
        h('b', {}, mark(titleOf(memo), query)),
        preview && h('span.ex', {}, mark(preview, query)),
        h('span.mt', {}, h('span', {}, mark(memo.client || NO_CLIENT, query)), atts.length > 0 && h('span.clip', {}, icon('clip'), String(atts.length)))),
      thumb,
      h('span.date', {}, shortDate(shownDate(memo), ctx.today())));
  }
  const list = (memos, query) => h('div', {}, memos.map((m) => row(m, query)));

  function results() {
    if (!ui.query.trim()) return [];
    const found = searchMemos(store.memos(), ui.query);
    if (!found.length) {
      return h('div.empty', {}, `‘${ui.query.trim()}’에 맞는 메모가 없습니다`,
        h('button.tbtn', { type: 'button', 'data-k': 'q-clear', onclick: () => { ui.query = ''; ctx.render(); $('main').querySelector('[data-k="q"]')?.focus(); } }, '검색어 지우기'));
    }
    return [h('h3', {}, h('span', {}, '검색 결과'), h('span', {}, `${found.length}건`)), list(found, ui.query.trim())];
  }
  function search() {
    ui.query = '';
    ctx.render();
    $('main').querySelector('[data-k="q"]')?.focus();
  }

  function screen(items, state) {
    const memos = aliveMemos(store.memos());
    if (ui.query !== null) {
      const out = h('div', {}, results());
      return [
        h('div.search', {}, h('label', {}, icon('search'), h('input', {
          type: 'search', 'data-k': 'q', 'aria-label': '메모 검색', placeholder: '제목, 내용, 거래처', value: ui.query,
          oninput: (e) => { ui.query = e.target.value; replace(out, results()); },
        })), h('button.tbtn', { type: 'button', 'data-k': 'q-cancel', onclick: () => { ui.query = null; ctx.render(); } }, '취소')),
        out,
      ];
    }
    const clients = [...new Set(memos.map((m) => m.client).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
    if (ui.memoClient && ui.memoClient !== NO_CLIENT && !clients.includes(ui.memoClient)) ui.memoClient = null;
    const chosen = ui.memoClient;
    const shown = chosen === null ? memos : memos.filter((m) => (m.client || NO_CLIENT) === chosen);
    const tab = (label, v) => h('button', { type: 'button', 'data-k': `mf-${label}`, 'aria-pressed': String(chosen === v), onclick: () => { ui.memoClient = v; ctx.render(); } }, label);
    const sort = (label) => h('button', { type: 'button', 'data-k': `ms-${label}`, 'aria-pressed': String(ui.memoSort === label), onclick: () => { ui.memoSort = label; ctx.render(); } }, label);
    let content;
    if (!memos.length) {
      content = h('div.empty', {}, '아직 메모가 없습니다', h('br'), '상담 기록, 회의록, 아이디어를 남겨 보세요',
        h('button.tbtn', { type: 'button', 'data-k': 'memo-new', onclick: () => create() }, '새 메모'));
    } else if (chosen !== null) {
      const tasks = chosen === NO_CLIENT ? [] : alive(items).filter((t) => t.area === 'work' && t.client === chosen && !t.done)
        .sort((a, b) => String(dueOf(a) ?? '9').localeCompare(String(dueOf(b) ?? '9')));
      content = [
        h('h3', {}, h('span', {}, '메모'), h('span', {}, `${shown.length}건`)), list(newestFirst(shown)),
        tasks.length > 0 && [h('h3', {}, h('span', {}, '할 일'), h('span', {}, `${tasks.length}건`)), h('div', {}, tasks.map((t) => ctx.row(t, { client: false, date: true })))],
      ];
    } else if (ui.memoSort === '거래처별') {
      content = [...clients, ''].map((c) => {
        const group = newestFirst(memos.filter((m) => (m.client || '') === c));
        return group.length > 0 && [h('h3.cl', {}, h('span', {}, c || NO_CLIENT), h('small', {}, String(group.length))), list(group)];
      });
    } else content = list(newestFirst(memos));
    return [
      h('div.hd', {}, h('div', {}, h('h1', {}, '메모'), h('p', {}, `메모 ${memos.length}건`)),
        h('div.r', {}, h('button.ib', { type: 'button', 'data-k': 'm-search', 'aria-label': '검색', onclick: search }, icon('search')), ctx.gear())),
      memos.length > 0 ? h('div.filter', {}, tab('전체', null), clients.map((c) => tab(c, c)), tab(NO_CLIENT, NO_CLIENT)) : h('div.rule.gap'),
      ctx.statusLine(state),
      memos.length > 0 && chosen === null && h('div.sort', {}, sort('최신순'), sort('거래처별')),
      content,
    ];
  }

  return {
    screen, renderEditor, open, create, close, row, search, addFiles,
    flush: () => persist(),
    isOpen: () => !!ed,
    openId: () => ed?.id,
  };
}
