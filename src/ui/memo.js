// 메모 목록·검색·편집·휴지통. design/MEMO.md, MEMO2.md, MEMO3.md
import { isPhoto, liveAttachments } from '../core/attach.js';
import { alive, dueOf, openFirst } from '../core/filters.js';
import {
  aliveMemos, byPinned, conflictCopy, copyText, createMemo, daysLeft, editMemo, insertPhotos, isBlankBody, isEmptyMemo,
  isTrashed, kindOf, linkable, linkedMemos, linksOf, linksOfMemo, markRanges, markSent, moveLine, NEXT_HEAD, newestFirst, newMemoId, nextContactOf, parseBody, photoIds,
  PHOTO_MAX, pinnedFirst, pinPreview, previewOf, restoreMemo, sameContent, searchMemos, searchPreview, searchWords,
  serializeBody, shareBody, shownDate, templateLines, TEMPLATES, templateTitle, titleOf, trashedMemos, trashMemo, unlinkPatches, wipeMemo,
} from '../core/memos.js';
import { localDate } from '../core/dates.js';
import { changeSpot, createUndo, pickVersions } from '../core/history.js';
import { companion } from '../core/companion.js';
import { fileAt, listCommits } from '../sync/github.js';
import { stampAfter } from '../core/items.js';
import { h, icon, replace } from './dom.js';
import { clock, longDate, monthDay, shortDate } from './format.js';
import { preparePhotos } from './files.js';
import { fillPrint, printNow } from './print.js';
import { enterEditor, leaveEditor } from './motion.js';

const NO_CLIENT = '거래처 없음';
const KINDS = [...Object.entries(TEMPLATES).map(([kind, t]) => [kind, t.label]), ['', '종류 없음']];
const kindLabel = (kind) => KINDS.find(([k]) => k === kind)[1];
// 직접 고친 것만 patch에 담는 필드
const PATCHED = ['kind', 'nextContact', 'links'];
const SAVE_MS = 1000;

export function createMemoUi(ctx) {
  const { ui, store, sync, $, attach, files, toast, guard } = ctx;
  let ed = null; // 편집 중: {id, exists, created, draft, patch, base, dirty, failed, messages, line, caret}
  let timer;
  const busy = new Set(); // 사진을 넣는 중인 메모 id
  const autoDropped = new Set(); // 비어서 저절로 지운 새 메모(늦게 온 사진·되돌리기로 살린다)

  // patch: 여기서 직접 바꾼 kind·pinnedAt만 담아, 다른 기기에서 바꾼 값을 덮지 않는다.
  const valueOf = (state) => ({
    title: state.draft.title, body: serializeBody(state.draft.lines), date: state.draft.date, client: state.draft.client, ...state.patch,
  });
  const value = () => valueOf(ed);
  const record = () => (ed ? store.getMemo(ed.id) : null);
  const draftOf = (m) => ({ title: m.title ?? '', lines: parseBody(m.body), date: m.date ?? null, client: m.client ?? '' });

  /* ---------- 되돌리기 ---------- */
  const snap = () => ({ title: ed.draft.title, lines: ed.draft.lines });
  function paintMove() {
    for (const [key, dir] of [['mt-up', -1], ['mt-down', 1]]) {
      const b = $('editor').querySelector(`[data-k="${key}"]`);
      if (b) b.disabled = !(ed && !ed.onTitle && ed.line !== undefined && moveLine(ed.draft.lines, ed.line, dir));
    }
  }
  function move(dir) {
    if (!ed) return;
    const at = settle();
    const out = ed.line === undefined ? null : moveLine(lines(), ed.line, dir);
    if (!out) return;
    ed.draft.lines = out.lines;
    ed.line = out.focus;
    changed();
    renderEditor();
    if (at) focusLine(out.focus, at.caret);
  }
  function paintUndo() {
    const set = (key, on) => { const b = $('editor').querySelector(`[data-k="${key}"]`); if (b) b.disabled = !on; };
    set('mt-undo', ed?.undo.canUndo());
    set('mt-redo', ed?.undo.canRedo());
  }
  // 조합 중(한글)이면 글자를 먼저 확정하고, 커서가 있던 자리를 돌려준다.
  function settle() {
    const el = document.activeElement;
    const typing = $('editor').contains(el) && el.tagName === 'TEXTAREA';
    const at = typing ? { key: el.dataset.k, caret: el.selectionStart } : null;
    if (typing && ctx.composing()) el.blur();
    return at;
  }
  function step(dir) {
    if (!ed) return;
    const at = settle();
    const state = ed.undo[dir]();
    if (!state) return;
    const spot = changeSpot(snap(), state);
    Object.assign(ed.draft, state);
    dirty();
    renderEditor();
    if (!at) return;
    const key = !spot ? at.key : spot.line === 'title' ? 'm-title' : `ln-${spot.line}`;
    const el = $('editor').querySelector(`[data-k="${key}"]`) ?? lineInput(lines().length - 1);
    if (!el) return;
    el.focus();
    const caret = Math.min(spot?.caret ?? at.caret, el.value.length);
    el.setSelectionRange(caret, caret);
  }
  function onShortcut(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const dir = key === 'z' || e.code === 'KeyZ' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' || e.code === 'KeyY' ? 'redo' : null;
    if (!dir) return;
    e.preventDefault();
    step(dir);
  }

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
      Object.assign(ed, { exists: true, dirty: false, failed: false, base: next, patch: {} });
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
  const canTemplate = () => isBlankBody(ed.draft.lines) && !liveAttachments(record()).length;
  function changed(key = null) {
    ed.undo.record(snap(), { key });
    dirty();
  }
  function dirty() {
    ed.dirty = true;
    const tpl = $('editor').querySelector('.tpl');
    if (tpl) tpl.hidden = !canTemplate();
    paintStatus();
    paintUndo();
    paintMove();
    clearTimeout(timer);
    timer = setTimeout(persist, SAVE_MS);
  }

  function statusText() {
    if (busy.has(ed.id)) return '사진 넣는 중';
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
    el.classList.toggle('late', !!ed.failed); // undefined를 주면 켜고 끄기를 번갈아 한다
  }

  /* ---------- 열고 닫기 ---------- */
  function open(id) {
    const memo = store.getMemo(id);
    if (!memo || memo.deleted) return;
    if (ed?.id !== id) {
      close(false);
      const draft = draftOf(memo);
      ed = { id, exists: true, created: false, draft, patch: {}, base: memo, dirty: false, messages: [], undo: createUndo(draft) };
    }
    ctx.render();
  }
  function create(preset = {}) {
    close(false);
    ed = {
      id: newMemoId(), exists: false, created: true, dirty: false, messages: [], base: null, patch: {},
      draft: { title: '', lines: parseBody(''), date: preset.date ?? null, client: preset.client ?? '' },
    };
    ed.undo = createUndo(ed.draft);
    ctx.render();
    $('editor').querySelector('.ed-title')?.focus({ preventScroll: true }); // 밀려 들어오는 중에 화면이 따라 움직이지 않게
  }
  function close(render = true) {
    if (!ed) return;
    persist();
    // 새로 만들었다가 모두 비운 메모는 남기지 않는다.
    const m = record();
    if (ed.created && m && !m.deleted && isEmptyMemo(m)) {
      store.putMemo({ ...m, deleted: true, updatedAt: stampAfter(m, Date.now()) });
      autoDropped.add(m.id);
      sync.schedule();
    }
    ed = null;
    attach.close();
    if (render) ctx.render();
  }

  const remove = guard(() => {
    persist();
    const before = record();
    if (ed) ed.removed = true;
    ed = null;
    if (before) {
      store.putMemo(trashMemo(before));
      sync.schedule();
      toast('휴지통으로 옮겼어요', guard(() => {
        const current = store.getMemo(before.id);
        if (!isTrashed(current)) return toast('이미 완전히 지워진 메모입니다');
        store.putMemo(restoreMemo(current));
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
    const added = await ctx.storeFiles(list, memo.id, listed(memo, target.draft.lines).length);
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

  // 본문에 보이는 첨부는 아래 첨부 목록과 5개 한도에서 뺀다.
  const listed = (memo, lines) => {
    const inBody = new Set(lines.filter((l) => l.type === 'photo').map((l) => l.id));
    return liveAttachments(memo).filter((a) => !inBody.has(a.id));
  };

  const field = (k) => (k in ed.patch ? ed.patch[k] : record()?.[k]);

  /* ---------- 열려 있든 닫혔든 그 메모를 고친다 ---------- */
  // change(draft)는 {title, lines, date, client, kind}를 바꾼다. false면 그대로 둔다.
  function apply(id, change) {
    if (ed?.id === id) {
      const now = Object.fromEntries(PATCHED.map((k) => [k, field(k)]));
      const d = { ...ed.draft, ...now };
      if (change(d) === false) return;
      const { kind, nextContact, links, ...draft } = d;
      const before = JSON.stringify(snap());
      ed.draft = draft;
      for (const k of PATCHED) if (d[k] !== now[k]) ed.patch[k] = d[k];
      if (JSON.stringify(snap()) !== before) ed.undo.reset(snap()); // 할 일 표시·되살린 줄은 ↶ 대상이 아니다
      ed.dirty = true;
      persist();
      return;
    }
    const memo = store.getMemo(id);
    if (!memo || (memo.deleted && !autoDropped.has(id))) return;
    const d = { ...draftOf(memo), kind: memo.kind, nextContact: memo.nextContact, links: memo.links };
    if (change(d) === false) return;
    const { lines, kind, nextContact, links, ...rest } = d;
    store.putMemo(editMemo(memo, {
      ...rest, body: serializeBody(lines), ...(kind !== undefined && { kind }), ...(nextContact !== undefined && { nextContact }), ...(links !== undefined && { links }), deleted: false,
    }));
    sync.schedule();
  }
  function setGone(memoId, attId, deleted) {
    const memo = store.getMemo(memoId);
    if (!memo?.attachments?.some((a) => a.id === attId)) return;
    const next = editMemo(memo, { attachments: memo.attachments.map((a) => (a.id === attId ? { ...a, deleted, at: Date.now() } : a)) });
    store.putMemo(next);
    if (ed?.id === memoId) ed.base = next;
    sync.schedule();
  }

  /* ---------- 본문 사진 ---------- */
  // 첨부는 id로만 찾는다. 충돌 사본의 사진은 원본 메모에 있다(own=false면 첨부는 지우지 않는다).
  function findPhoto(id) {
    const own = record()?.attachments?.find((a) => a.id === id);
    if (own) return own.deleted ? null : { att: own, own: true };
    const others = store.memos().flatMap((m) => m.attachments ?? []).filter((a) => a.id === id);
    const att = others.find((a) => !a.deleted) ?? others[0];
    return att ? { att, own: false } : null;
  }
  const removeLine = guard((i) => {
    const id = ed.id;
    const line = lines()[i];
    if (line?.type !== 'photo') return;
    persist();
    const own = !!findPhoto(line.id)?.own;
    lines().splice(i, 1);
    if (!lines().length) lines().push({ type: 'text', done: false, text: '' });
    const drop = own && !lines().some((l) => l.id === line.id);
    ed.undo.reset(snap()); // 사진은 첨부와 묶여 있어 알림의 '되돌리기'를 쓴다
    ed.dirty = true;
    persist();
    if (drop) setGone(id, line.id, true);
    ctx.render();
    toast('사진을 삭제했습니다', guard(() => {
      apply(id, (d) => { d.lines = [...d.lines]; d.lines.splice(Math.min(i, d.lines.length), 0, line); });
      if (drop) setGone(id, line.id, false);
      toast('되돌렸습니다');
      ctx.render();
    }));
  });

  // 지금 커서: {line, caret, ref}. 커서를 둔 적이 없으면 null.
  function cursor() {
    const el = document.activeElement;
    const here = $('editor').contains(el) && /^ln-(\d+)$/.exec(el.dataset.k ?? '');
    const i = here ? Number(here[1]) : ed.line;
    if (i === undefined) return null;
    return { line: i, caret: here ? el.selectionStart : ed.caret, ref: lines()[i] };
  }

  async function addPhotos(target, list, at) {
    if (!target || !list.length) return;
    const id = target.id;
    const current = () => (ed?.id === id ? ed : null);
    const memoNow = () => store.getMemo(id);
    const linesNow = () => current()?.draft.lines ?? (memoNow() ? parseBody(memoNow().body) : target.draft.lines);
    busy.add(id);
    paintStatus();
    try {
      const { photos, others, messages } = await preparePhotos(list);
      const room = Math.max(0, PHOTO_MAX - linesNow().filter((l) => l.type === 'photo').length);
      if (photos.length > room) messages.push(`본문 사진은 메모 하나에 ${PHOTO_MAX}장까지예요. ${photos.length - room}장은 빠졌어요`);
      const inBody = await ctx.storePrepared(photos.slice(0, room), id);
      const asFile = others.length ? await ctx.storeFiles(others, id, listed(memoNow(), linesNow()).length) : { attachments: [], messages: [] };
      messages.push(...inBody.messages, ...asFile.messages,
        ...asFile.attachments.map((a) => `“${a.name}”은 본문에 넣을 수 없는 형식이라 첨부했어요`));
      // 한글 조합 중에 줄을 끼우면 글자가 엉뚱한 줄로 간다.
      while (ctx.composing()) await new Promise((resolve) => addEventListener('compositionend', resolve, { once: true }));
      busy.delete(id);
      if (target.removed) return; // 그사이 메모를 지웠다
      const live = current();
      const ids = inBody.attachments.map((a) => a.id);
      const added = [...inBody.attachments, ...asFile.attachments];
      if (live) {
        live.messages = messages;
        if (added.length && !persist(!live.exists)) return;
        let focus = null;
        if (ids.length) {
          const found = at ? live.draft.lines.indexOf(at.ref) : -1;
          const put = insertPhotos(live.draft.lines, at && { line: found < 0 ? at.line : found, caret: at.caret }, ids);
          live.draft.lines = put.lines;
          live.undo.reset({ title: live.draft.title, lines: put.lines });
          focus = put.focus;
        }
        if (added.length) {
          const next = editMemo(record(), { attachments: [...(record().attachments ?? []), ...added] });
          store.putMemo(next);
          Object.assign(live, { base: next, dirty: true });
          persist();
          sync.schedule();
        }
        ctx.render();
        if (focus !== null) focusLine(focus, 0);
        return;
      }
      if (!added.length) return;
      // 메모를 닫았으면 그 메모 끝에 넣는다.
      const memo = memoNow() ?? createMemo(valueOf(target), { id });
      if (memo.deleted && !autoDropped.has(id)) return;
      const body = serializeBody(ids.length ? insertPhotos(parseBody(memo.body), null, ids).lines : parseBody(memo.body));
      store.putMemo(editMemo(memo, { body, attachments: [...(memo.attachments ?? []), ...added], deleted: false }));
      sync.schedule();
      ctx.render();
    } finally {
      busy.delete(id);
      paintStatus();
    }
  }
  const insert = guard(addPhotos);
  // 파일 입력칸은 다시 그려지지 않는 곳에 둔다(고르는 동안 화면이 새로 그려져도 결과를 받는다).
  let picking = null;
  const photoInput = (key, props) => {
    const input = h('input', {
      type: 'file', accept: 'image/*', ...props, hidden: true, 'data-k': key,
      onchange: (e) => { const list = [...e.target.files]; e.target.value = ''; if (picking) insert(picking.target, list, picking.at); },
    });
    document.body.append(input);
    return input;
  };
  const gallery = photoInput('ph-gallery-input', { multiple: true });
  const camera = photoInput('ph-camera-input', { capture: 'environment' });
  const pick = (input) => () => { picking = { target: ed, at: cursor() }; input.click(); };
  // PC 붙여넣기: 본문 줄에 커서가 있고 모두 그림이면 본문에 넣는다.
  function pastePhotos(list) {
    if (!ed || !/^ln-/.test(document.activeElement?.dataset.k ?? '') || !list.every((f) => f.type.startsWith('image/'))) return false;
    insert(ed, list, cursor());
    return true;
  }

  /* ---------- 템플릿 ---------- */
  function useTemplate(kind) {
    const id = ed.id;
    const d = ed.draft;
    const before = { lines: d.lines.map((l) => ({ ...l })), title: d.title, date: d.date, kind: ed.patch.kind ?? record()?.kind ?? '' };
    const blank = isBlankBody(d.lines);
    const keep = blank ? [] : d.lines.at(-1).type === 'text' && !d.lines.at(-1).text ? [...d.lines] : [...d.lines, { type: 'text', done: false, text: '' }];
    d.lines = [...keep, ...templateLines(kind)];
    if (!d.title.trim()) d.title = templateTitle(kind, d.client, d.date ?? ctx.today());
    d.date ??= ctx.today();
    if (!before.kind) ed.patch.kind = kind;
    changed();
    renderEditor();
    focusLine(keep.length + 1, 0);
    toast(`${TEMPLATES[kind].label} 템플릿을 넣었어요`, guard(() => {
      apply(id, (now) => { Object.assign(now, before, { lines: before.lines.map((l) => ({ ...l })) }); });
      toast('되돌렸습니다');
      ctx.render();
    }));
  }
  const templateMenu = () => attach.sheetMenu('템플릿 넣기', '지금 글 뒤에 덧붙여요',
    Object.entries(TEMPLATES).map(([kind, t]) => ({ key: `tp-${kind}`, label: t.label, onclick: () => useTemplate(kind) })));

  /* ---------- 메모 연결 ---------- */
  // 저장 전의 내용까지 반영한 목록(열린 메모의 links는 patch에 있을 수 있다)
  const withOpen = () => store.memos().map((x) => (x.id === ed.id ? { ...x, links: field('links') } : x));
  function addLink(id, otherId) {
    apply(id, (d) => { d.links = [...linksOfMemo({ id, links: d.links }), otherId]; });
    ctx.render();
  }
  function pickLink() {
    if (!persist(!ed.exists)) return;
    const id = ed.id;
    const box = h('div.linkpick');
    const paint = (query) => {
      const found = linkable(store.memos(), id, query);
      replace(box, found.map((x) => h('button', { type: 'button', 'data-k': `lk-${x.id}`, onclick: () => { attach.close(); addLink(id, x.id); } },
        h('span', {}, titleOf(x)), h('small', {}, shortDate(shownDate(x), ctx.today())))),
      !found.length && h('p', {}, '연결할 메모가 없습니다'));
    };
    const input = h('input.in', { type: 'search', 'aria-label': '연결할 메모 검색', placeholder: '제목, 내용, 거래처', 'data-k': 'lk-q', oninput: (e) => paint(e.target.value) });
    paint('');
    attach.sheetMenu('메모 연결', '고르면 두 메모에서 서로 보여요', [], h('div', {}, input, box));
  }
  function unlink(other) {
    const id = ed.id;
    const patches = unlinkPatches(withOpen(), id, other);
    for (const p of patches) apply(p.id, (d) => { d.links = p.links; });
    ctx.render();
    toast('연결을 끊었어요', guard(() => {
      for (const p of patches) {
        const to = p.id === id ? other : id;
        apply(p.id, (d) => { d.links = [...linksOfMemo({ id: p.id, links: d.links }), to]; });
      }
      toast('되돌렸습니다');
      ctx.render();
    }));
  }
  const linkRow = ({ memo: x, back }) => h('div.row.lkrow', {},
    h('button.tx', { type: 'button', 'data-k': `ln-to-${x.id}`, onclick: () => open(x.id) },
      h('b', {}, titleOf(x)), h('span.ex', {}, back ? '나를 연결한 메모' : `${shortDate(shownDate(x), ctx.today())}, ${x.client || NO_CLIENT}`)),
    h('button.ib', { type: 'button', 'data-k': `ln-off-${x.id}`, 'aria-label': `연결 끊기: ${titleOf(x)}`, onclick: () => unlink(x.id) }, icon('x')));

  /* ---------- 이전 버전 ---------- */
  const when = (at) => `${monthDay(localDate(new Date(at)))} ${clock(at)}`;
  const lineCount = (body) => parseBody(body).filter((l) => l.type === 'photo' || l.text.trim()).length;
  function pickVersion() {
    const { token, path } = store.config();
    if (!token) return toast('동기화를 켜면 볼 수 있어요');
    if (!navigator.onLine) return toast('연결되면 볼 수 있어요');
    persist();
    const id = ed.id;
    const file = companion(path, 'memos');
    const box = h('div.linkpick');
    const snapshots = [];
    let page = 0;
    // 창을 닫았거나 다른 메모를 열었으면 늦게 온 응답은 버린다.
    const stale = () => ed?.id !== id || !box.isConnected;
    async function load() {
      page += 1;
      replace(box, h('p', {}, '불러오는 중'));
      try {
        const get = (...args) => fetch(...args);
        const commits = await listCommits(get, { token, path: file, page });
        for (let i = 0; i < commits.length; i += 4) {
          const docs = await Promise.all(commits.slice(i, i + 4).map((c) => fileAt(get, { token, path: file, ref: c.sha })));
          if (stale()) return;
          docs.forEach((doc, k) => {
            const memo = Array.isArray(doc?.memos) ? doc.memos.find((m) => m?.id === id && (!m.deleted || m.trashedAt)) : null;
            snapshots.push({ at: commits[i + k].at, memo: memo ?? null });
          });
        }
        if (stale()) return;
        const found = pickVersions(snapshots, value());
        replace(box, found.map((v, k) => h('button', { type: 'button', 'data-k': `vr-${k}`, onclick: () => showVersion(v) },
          h('span', {}, when(v.at)), h('small', {}, `${lineCount(v.body)}줄`))),
        !found.length && h('p', {}, commits.length === 20 ? '최근 기록에는 없어요' : '이전 버전이 없어요'),
        commits.length === 20 && h('button', { type: 'button', 'data-k': 'vr-more', onclick: load }, '더 보기'));
      } catch (error) {
        if (!stale()) replace(box, h('p', {}, error.message));
      }
    }
    attach.sheetMenu('이전 버전', '동기화한 기록에서 불러와요', [], box);
    load();
  }
  function showVersion(v) {
    attach.close();
    ed.view = v;
    ctx.render();
  }
  function closeVersion() {
    if (!ed?.view) return;
    ed.view = null;
    ctx.render();
  }
  function restoreVersion(v) {
    const id = ed.id;
    const put = (fields) => apply(id, (d) => { Object.assign(d, fields, { lines: parseBody(fields.body) }); delete d.body; });
    const d = ed.draft;
    const before = { title: d.title, body: serializeBody(d.lines), date: d.date, client: d.client };
    ed.view = null;
    put({ title: v.title, body: v.body, date: v.date, client: v.client });
    ctx.render();
    toast('지난 내용으로 되돌렸어요', guard(() => { put(before); toast('되돌렸습니다'); ctx.render(); }));
  }
  function copyVersion(v) {
    const memo = createMemo({
      title: `${titleOf(v)} (이전 버전)`, body: v.body, date: v.date, client: v.client, ...(kindOf({ kind: field('kind') }) && { kind: field('kind') }),
    });
    store.putMemo(memo);
    sync.schedule();
    open(memo.id);
    toast('새 메모로 복사했어요');
  }
  function versionLine(line) {
    if (line.type === 'photo') {
      const found = findPhoto(line.id);
      if (!found) return h('div.ph-gone', {}, h('span', {}, '삭제된 사진입니다'));
      const img = h('img', { alt: line.alt, src: files.cached(line.id) });
      if (!files.cached(line.id)) files.url(found.att).then((url) => { if (url) img.src = url; }).catch(() => {});
      return h('div.vph', {}, img);
    }
    const mark = line.type === 'check' ? (line.done ? '☑ ' : '☐ ') : line.type === 'bullet' ? '• ' : '';
    return h(`p.vl.${line.type}`, {}, `${mark}${line.text}`);
  }
  function versionScreen() {
    const v = ed.view;
    return h('div.ed', {},
      h('div.edtop', {},
        h('button.back.vback', { type: 'button', 'data-k': 'v-back', onclick: closeVersion }, icon('prev'), '돌아가기'),
        h('span.ed-status', {}, '읽기 전용'), h('span.r')),
      h('div.edbody', {},
        h('p.cap', {}, `${when(v.at)}의 내용`),
        h('h2.vtitle', {}, v.title || titleOf(v)),
        h('div.meta', {}, h('span', {}, v.date ? longDate(v.date) : '날짜 없음'), h('span', {}, v.client || '거래처 없음')),
        parseBody(v.body).map(versionLine)),
      h('div.tool.vacts', {},
        h('button.btn', { type: 'button', 'data-k': 'v-copy', onclick: guard(() => copyVersion(v)) }, '새 메모로 복사'),
        h('button.btn.fill', { type: 'button', 'data-k': 'v-restore', onclick: guard(() => restoreVersion(v)) }, '이 내용으로 되돌리기')));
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
      // "- "는 글머리표, 글머리표에서 "[ ] "를 이어 치면 체크.
      const source = line.type === 'bullet' && /^\[[ xX]?\] /.test(el.value) ? `- ${el.value}`
        : line.type === 'text' && /^(- |## )/.test(el.value) ? el.value : null;
      const typed = source && parseBody(source.replace('- [] ', '- [ ] '))[0];
      if (typed) {
        lines()[i] = typed;
        changed();
        renderEditor();
        return focusLine(i, typed.text.length);
      }
      line.text = el.value;
      if (!el.value.trim()) delete line.task; // 내용을 다 지우면 보낸 표시도 없앤다
      fit(el);
      changed(String(i));
      return paintUnder();
    }
    // 줄바꿈(엔터, 붙여넣기)은 줄을 나눈다.
    const [first, ...rest] = el.value.split('\n');
    const inList = line.type === 'check' || line.type === 'bullet';
    if (inList && !first && rest.length === 1 && !rest[0]) {
      Object.assign(line, { type: 'text', done: false, text: '' });
      delete line.task;
      changed();
      renderEditor();
      return focusLine(i, 0);
    }
    line.text = first;
    const more = rest.map((t) => {
      const parsed = parseBody(t)[0];
      return parsed.type === 'text' && inList ? { type: line.type, done: false, text: t } : parsed;
    });
    // 줄 맨 앞에서 엔터를 치면 보낸 표시는 내용을 따라간다. 그 밖에는 윗줄에 남는다.
    if (line.task && !first.trim()) {
      if (more[0]?.type === 'check' && more[0].text.trim()) more[0].task = line.task;
      delete line.task;
    }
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
      delete line.task;
      changed();
      renderEditor();
      return focusLine(i, 0);
    }
    if (!i) return;
    e.preventDefault();
    // 사진은 키보드로 지우지 않고, 사진을 건너 글을 합치지도 않는다. 빈 줄만 없앤다.
    if (lines()[i - 1].type === 'photo') {
      if (line.text) return;
      lines().splice(i, 1);
      changed();
      renderEditor();
      const up = lines().slice(0, i).findLastIndex((l) => l.type !== 'photo');
      if (up >= 0) focusLine(up, lines()[up].text.length);
      else e.target.blur();
      return;
    }
    const at = lines()[i - 1].text.length;
    lines()[i - 1].text += line.text;
    lines().splice(i, 1);
    changed();
    renderEditor();
    focusLine(i - 1, at);
  }
  // 도구줄: 커서가 있는 줄의 종류를 바꾼다.
  function toggleType(type) {
    let i = Math.min(ed.line ?? lines().length - 1, lines().length - 1);
    let line = lines()[i];
    if (line.type === 'photo') { // 사진 줄은 바꾸지 않고 아래에 새 줄
      line = { type: 'text', done: false, text: '' };
      lines().splice(++i, 0, line);
    }
    Object.assign(line, { type: line.type === type ? 'text' : type, done: false });
    delete line.task;
    changed();
    renderEditor();
    focusLine(i, line.text.length);
  }
  function addTail() {
    lines().push({ type: 'text', done: false, text: '' });
    changed();
    renderEditor();
    focusLine(lines().length - 1, 0);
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
  function pickKind() {
    const now = kindOf({ kind: field('kind') });
    attach.sheetMenu('메모 종류', null, KINDS.map(([kind, label]) => ({
      key: `mk-${kind || 'none'}`, label, sel: kind === now,
      onclick: () => { ed.patch.kind = kind; changed(); persist(); renderEditor(); },
    })));
  }
  // 출력: 지금 보고 있는 내용 그대로(저장 전 글자 포함). 사진은 이 기기에 받아 둔 것만 찍힌다.
  const printData = () => ed && { memo: { ...record(), ...value() }, photo: (id) => { const att = findPhoto(id)?.att; return att ? files.cached(att.id) || null : null; } };
  const printMemo = () => {
    fillPrint(printData());
    printNow();
  };
  const more = () => attach.sheetMenu(titleOf(value()), null, [
    { key: 'me-copy', icon: 'copy', label: '전체 복사', onclick: async () => {
      toast(await files.copy(copyText(value())) ? '메모 전체를 복사했어요' : '복사하지 못했어요');
    } },
    { key: 'me-share', icon: 'share', label: '공유', onclick: async () => {
      const shared = await files.shareText(titleOf(value()), `${ed.draft.title ? `${ed.draft.title}\n\n` : ''}${shareBody(value().body)}`);
      if (!shared) toast('내용을 복사했습니다');
    } },
    { key: 'me-print', icon: 'print', label: '출력', onclick: printMemo },
    { key: 'me-link', icon: 'link', label: '메모 연결', submenu: true, onclick: pickLink },
    ed.exists && store.config().provider !== 'google' && { key: 'me-hist', icon: 'doc', label: '이전 버전', submenu: true, onclick: pickVersion },
    !canTemplate() && { key: 'me-tpl', icon: 'note', label: '템플릿 넣기', submenu: true, onclick: templateMenu },
    { key: 'me-del', icon: 'trash', label: '휴지통으로', red: true, onclick: remove },
  ].filter(Boolean));
  function attachMenu() {
    const input = $('editor').querySelector.bind($('editor'));
    const click = (key) => () => input(`[data-k="${key}-input"]`)?.click();
    attach.sheetMenu('첨부', '사진과 PDF·문서, 파일당 10MB, 5개까지', [
      !ctx.desktop.matches && { key: 'am-camera', icon: 'camera', label: '사진 촬영', onclick: click('at-camera') },
      !ctx.desktop.matches && { key: 'am-gallery', icon: 'image', label: '갤러리', onclick: click('at-gallery') },
      { key: 'am-file', icon: 'clip', label: '파일 선택', onclick: click('at-file') },
    ].filter(Boolean));
  }
  const liveTask = (id) => {
    const t = id ? store.get(id) : null;
    return t && !t.deleted ? t : null;
  };
  function makeTask() {
    const at = cursor();
    if (!persist(!ed.exists)) return;
    const memoId = ed.id;
    const line = at && lines()[at.line];
    const fromLine = line?.type === 'check' && !!line.text.trim();
    const title = fromLine ? line.text.trim() : titleOf(value());
    const source = fromLine ? { line: at.line, text: title, prev: line.task } : null;
    // 할 일을 저장했을 때에만 그 줄에 표시를 붙인다.
    const open = () => ctx.openTaskFromMemo(store.getMemo(memoId), title, source && guard((item) => {
      apply(memoId, (d) => {
        const next = markSent(d.lines, source, item.id);
        if (!next) return false;
        d.lines = next;
        return true;
      });
    }));
    const existing = fromLine ? liveTask(line.task) : alive(store.items()).find((t) => t.memoId === memoId && t.title === title);
    if (!existing) return open();
    attach.sheetMenu('이미 할 일로 보낸 줄이에요', title, [
      { key: 'tk-open', icon: 'open', label: '그 할 일 열기', onclick: () => ctx.openTask(existing.id) },
      { key: 'tk-new', icon: 'plus', label: '하나 더 만들기', onclick: open },
    ]);
  }

  /* ---------- 줄 아래: 주소 열기, 다음 연락일 제안 ---------- */
  function contact() {
    const d = ed.draft;
    const made = record()?.createdAt;
    const found = nextContactOf(d.lines, d.date ?? (made ? localDate(new Date(made)) : ctx.today()), ctx.today());
    if (!found) return null;
    const answered = field('nextContact') === found.date;
    const task = answered && ed.exists ? alive(store.items()).find((t) => t.memoId === ed.id && t.due === found.date) : null;
    return answered && !task ? null : { ...found, task };
  }
  function makeContact(date) {
    if (!persist(!ed.exists)) return;
    const memoId = ed.id;
    const v = value();
    ctx.openTaskFromMemo(store.getMemo(memoId), `${v.client || titleOf(v)} 연락`,
      guard(() => apply(memoId, (d) => { d.nextContact = date; })), { due: date, client: v.client });
  }
  const skipContact = (date) => {
    ed.patch.nextContact = date;
    changed();
    persist();
    paintUnder();
  };
  function underOf(i, next) {
    const line = lines()[i];
    const links = line.type === 'photo' ? [] : linksOf(line.text).map((url, k) => h('a.url', {
      href: url.href, target: '_blank', rel: 'noopener noreferrer', 'data-k': `url-${i}-${k}`,
    }, icon('link'), h('span', {}, h('b', {}, url.host), url.rest), h('em', {}, '열기')));
    if (next?.line !== i) return links;
    const day = longDate(next.date);
    return [...links, next.task
      ? h('div.sug.made', {}, h('span', {}, `${day} 연락 할 일 만듦`), h('button', { type: 'button', 'data-k': 'nc-open', onclick: () => ctx.openTask(next.task.id) }, '열기 ›'))
      : h('div.sug', {}, h('span', {}, h('b', {}, `${day} 연락`), ' 할 일로 만들까요?'), h('div', {},
        h('button', { type: 'button', 'data-k': 'nc-skip', onclick: () => skipContact(next.date) }, '괜찮아요'),
        h('button.go', { type: 'button', 'data-k': 'nc-make', onclick: () => makeContact(next.date) }, '만들기')))];
  }
  // 입력하는 동안에는 줄 아래 것만 다시 그린다.
  function paintUnder() {
    if (!ed) return;
    const next = contact();
    const had = !!$('editor').querySelector('.sug');
    $('editor').querySelectorAll('.under').forEach((el, i) => el.replaceChildren(...underOf(i, next)));
    if (!had) $('editor').querySelector('.sug')?.scrollIntoView({ block: 'nearest' }); // 키보드·화면 아래에 가려지지 않게
  }
  const hint = (i) => {
    let k = i - 1;
    while (k >= 0 && lines()[k].type !== 'head') k--;
    return k === i - 1 && lines()[k]?.text.trim() === NEXT_HEAD ? '예: 12/28' : '';
  };

  function lineView(line, i, photos) {
    if (line.type === 'photo') {
      const found = findPhoto(line.id);
      const erase = () => h('button.ph-line', { type: 'button', 'data-k': `phl-${i}`, onclick: () => removeLine(i) }, '지우기');
      if (!found) return h('div.ph-gone', {}, h('span', {}, '삭제된 사진입니다'), erase());
      const byId = (att) => removeLine(lines().findIndex((l) => l.type === 'photo' && l.id === att.id));
      return h('div.ph-row', {}, attach.photo(found.att, {
        list: photos, canDiscard: (att) => !!findPhoto(att.id)?.own, onRemove: () => removeLine(i), onDiscard: byId,
      }), !found.own && erase());
    }
    const d = ed.draft;
    const task = line.type === 'check' ? liveTask(line.task) : null;
    // 줄 객체로 위치를 찾는다(사진이 끼어들면 번호가 밀린다).
    const at = () => lines().indexOf(line);
    return h(`div.ln.${line.type}${line.done ? '.on' : ''}`, {},
      line.type === 'bullet' && h('i.dot'),
      line.type === 'check' && h('button.box', {
        type: 'button', 'data-k': `cb-${i}`, 'aria-label': `${line.done ? '체크 해제' : '체크'}: ${line.text}`,
        onclick: () => { line.done = !line.done; changed(); renderEditor(); },
      }, h('i', {}, icon('check'))),
      h('textarea', {
        rows: '1', 'data-k': `ln-${i}`, 'aria-label': line.type === 'head' ? '소제목' : '내용', value: line.text,
        placeholder: d.lines.length === 1 && line.type === 'text' ? '내용을 적으세요' : hint(i),
        onfocus: () => { if (ed) { ed.line = at(); ed.onTitle = false; paintMove(); } },
        onblur: (e) => { if (ed) ed.caret = e.target.selectionStart; },
        oninput: (e) => { if (ed && at() >= 0) onLineInput(at(), e.target); },
        onkeydown: (e) => { if (ed && at() >= 0) onLineKey(at(), e); },
      }),
      task && h('button.sent', { type: 'button', 'data-k': `st-${i}`, onclick: () => ctx.openTask(task.id) }, task.done ? '완료 ›' : '할 일 ›'));
  }

  function editor() {
    const memo = record();
    const d = ed.draft;
    const atts = listed(memo, d.lines);
    const photos = d.lines.filter((l) => l.type === 'photo').map((l) => findPhoto(l.id)?.att).filter(Boolean);
    const linked = memo ? alive(store.items()).filter((t) => t.memoId === memo.id) : [];
    const pinned = !!field('pinnedAt');
    const next = contact();
    const rel = memo ? linkedMemos(withOpen(), memo.id) : [];
    const tool = (key, name, label, onclick, text) => h(`button${key === 'mt-make' ? '.make' : ''}`,
      { type: 'button', 'data-k': key, 'aria-label': label, onpointerdown: (e) => e.preventDefault(), onclick }, name && icon(name), text);
    const short = (text) => h('span.lb', {}, text);
    const togglePin = () => {
      ed.patch.pinnedAt = pinned ? null : Date.now();
      changed();
      persist();
      ctx.render();
    };
    return h('div.ed', { onkeydown: onShortcut },
      h('div.edtop', {},
        h('button.back', { type: 'button', 'data-k': 'm-back', onclick: () => close() }, icon('prev'), '메모'),
        h(`button.ed-status${ed.failed ? '.late' : ''}`, { type: 'button', role: 'status', onclick: () => ed.failed && persist(true) }, statusText()),
        h('div.r', {},
          h('button.ib.pin', { type: 'button', 'data-k': 'm-pin', 'aria-label': pinned ? '고정 해제' : '고정', 'aria-pressed': String(pinned), onclick: togglePin }, icon('pin')),
          h('button.ib', { type: 'button', 'data-k': 'm-more', 'aria-label': '더보기', onclick: more }, icon('dots')))),
      h('div.edbody', {},
        h('textarea.ed-title', {
          rows: '1', 'data-k': 'm-title', 'aria-label': '제목', placeholder: '제목', value: d.title,
          onfocus: () => { if (ed) { ed.onTitle = true; paintMove(); } },
          oninput: (e) => { d.title = e.target.value.replace(/\n/g, ''); if (e.target.value !== d.title) { e.target.value = d.title; focusLine(0, 0); } fit(e.target); changed('title'); },
        }),
        h('div.meta', {},
          h('button', { type: 'button', 'data-k': 'm-date', onclick: pickDate }, icon('cal'), d.date ? longDate(d.date) : '날짜 없음'),
          h('button', { type: 'button', 'data-k': 'm-client', onclick: pickClient }, icon('work'), d.client || '거래처 없음'),
          h('button', { type: 'button', 'data-k': 'm-kind', onclick: pickKind }, icon('note'), kindLabel(kindOf({ kind: field('kind') })))),
        h('div.tpl', { hidden: !canTemplate() }, h('span', {}, '템플릿'),
          Object.entries(TEMPLATES).map(([kind, t]) => h('button', { type: 'button', 'data-k': `tp-${kind}`, onclick: () => useTemplate(kind) }, t.label))),
        d.lines.map((line, i) => [lineView(line, i, photos), h('div.under', {}, underOf(i, next))]),
        d.lines.at(-1)?.type === 'photo' && h('button.tail', { type: 'button', 'data-k': 'ln-tail', 'aria-label': '아래에 글 쓰기', onclick: addTail }),
        attach.area({ list: atts, label: false, pickers: false, onRemove: discard, onDiscard: discard, messages: ed.messages }),
        // 도구줄의 첨부 메뉴가 누를 파일 입력칸
        h('div.hidden-pickers', { hidden: true }, attach.area({ list: [], label: false, onAdd: addFiles, pc: ctx.desktop.matches })),
        linked.length > 0 && h('div.linked', {}, h('label', {}, '이 메모에서 만든 할 일'), h('div', {}, openFirst(linked).map((t) => ctx.row(t, { date: true, client: false })))),
        rel.length > 0 && h('div.linked', {}, h('label', {}, '연결된 메모'), h('div', {}, rel.map(linkRow)))),
      h('div.tool.sub', {},
        tool('mt-undo', 'undo', '되돌리기', () => step('undo')),
        tool('mt-redo', 'redo', '다시', () => step('redo')),
        h('span.mv', {}, '줄 옮기기'),
        tool('mt-up', 'up', '줄 위로', () => move(-1)),
        tool('mt-down', 'down2', '줄 아래로', () => move(1))),
      h('div.tool', {},
        tool('mt-head', 'head', '소제목', () => toggleType('head'), short('소제목')),
        tool('mt-check', 'list', '체크', () => toggleType('check'), short('체크')),
        tool('mt-bullet', 'bullet', '글머리표', () => toggleType('bullet')),
        tool('mt-photo', 'image', '갤러리에서 사진 넣기', pick(gallery)),
        tool('mt-camera', 'camera', '사진 찍어 넣기', pick(camera)),
        tool('mt-att', 'clip', '파일 첨부', attachMenu),
        tool('mt-make', 'plus', '할 일 만들기', makeTask, h('span.mk-t', {}, '할 일'))));
  }

  function renderEditor() {
    const root = $('editor');
    const memo = record();
    if (ed && ed.exists && (!memo || memo.deleted)) ed = null;
    // 동기화로 바뀐 내용은 고치는 중이 아닐 때 다시 읽는다.
    if (ed && memo && !ed.dirty && ed.base?.updatedAt !== memo.updatedAt) {
      Object.assign(ed, { draft: draftOf(memo), base: memo });
      ed.undo.reset(snap());
    }
    const was = root.classList.contains('on');
    if (was && !ed) leaveEditor(root);
    root.classList.toggle('on', !!ed);
    // 같은 메모를 같은 화면으로 다시 그릴 때만 스크롤 위치를 지킨다.
    const shown = ed ? `${ed.id}:${ed.view ? 'v' : 'e'}` : '';
    const top = root.dataset.shown === shown ? root.querySelector('.edbody')?.scrollTop ?? 0 : 0;
    root.dataset.shown = shown;
    if (ed) replace(root, ed.view ? versionScreen() : editor());
    else replace(root, ui.view === '메모' && ctx.wide.matches && h('div.empty.small', {}, '메모를 고르면 여기에서 고칠 수 있습니다'));
    const body = root.querySelector('.edbody');
    if (!body) return;
    root.querySelectorAll('textarea').forEach(fit);
    body.scrollTop = top;
    paintUndo();
    paintMove();
    if (!was) enterEditor(root);
  }

  /* ---------- 목록 ---------- */
  const mark = (text, words) => (words.length ? markRanges(text, words).map((r) => (r.hit ? h('mark', {}, r.text) : r.text)) : text);
  // full: 고른 거래처의 고정 메모(미리보기 3줄), pin: 제목 앞 핀
  function row(memo, { words = [], full = false, pin = false } = {}) {
    const atts = liveAttachments(memo);
    const inBody = new Set(photoIds(memo));
    const clips = atts.filter((a) => !inBody.has(a.id)).length;
    const photo = atts.find(isPhoto);
    const preview = full ? pinPreview(memo) : words.length ? searchPreview(memo, words) : previewOf(memo);
    const thumb = photo && !full && h('span.pic', {}, icon('image'));
    if (thumb) {
      const img = h('img', { alt: '', src: files.cached(photo.id) });
      if (files.cached(photo.id)) replace(thumb, img);
      else files.url(photo).then((url) => { if (url) { img.src = url; replace(thumb, img); } }).catch(() => {});
    }
    return h(`div.row.mrow${ed?.id === memo.id ? '.sel' : ''}`, {},
      h('button.tx', { type: 'button', 'data-k': `memo-${memo.id}`, onclick: () => open(memo.id) },
        h('b', {}, pin && !!memo.pinnedAt && icon('pin'), mark(titleOf(memo), words)),
        preview && h(full ? 'span.pre' : 'span.ex', {}, mark(preview, words)),
        h('span.mt', {}, h('span', {}, kindOf(memo) && `${kindLabel(kindOf(memo))}, `, mark(memo.client || NO_CLIENT, words)), clips > 0 && h('span.clip', {}, icon('clip'), String(clips)))),
      thumb,
      h('span.date', {}, shortDate(shownDate(memo), ctx.today())));
  }
  const list = (memos, options) => h('div', {}, memos.map((m) => row(m, options)));
  const heading = (title, count) => h('h3', {}, h('span', {}, title), h('span', {}, count));

  function results() {
    if (!ui.query.trim()) return [];
    const found = searchMemos(store.memos(), ui.query);
    if (!found.length) {
      return h('div.empty', {}, `‘${ui.query.trim()}’에 맞는 메모가 없습니다`,
        h('button.tbtn', { type: 'button', 'data-k': 'q-clear', onclick: () => { ui.query = ''; ctx.render(); $('main').querySelector('[data-k="q"]')?.focus(); } }, '검색어 지우기'));
    }
    return [heading('검색 결과', `${found.length}건`), list(found, { words: searchWords(ui.query) })];
  }
  function search() {
    ui.query = '';
    ctx.render();
    $('main').querySelector('[data-k="q"]')?.focus();
  }

  /* ---------- 휴지통 ---------- */
  const openTrash = (on) => () => { ui.trash = on; ctx.render(); };
  // 확인하는 사이에 복구됐을 수 있어 지금도 휴지통인 것만 지운다.
  const wipe = (ids) => guard(() => {
    const list = ids.map((id) => store.getMemo(id)).filter(isTrashed);
    store.putMemos(list.map((m) => wipeMemo(m)));
    sync.schedule();
    ctx.render();
  });
  const restore = (id) => guard(() => {
    const memo = store.getMemo(id);
    if (!isTrashed(memo)) return ctx.render();
    store.putMemo(restoreMemo(memo));
    sync.schedule();
    toast('복구했어요');
    ctx.render();
  });
  function trashScreen() {
    const bin = trashedMemos(store.memos());
    return [
      h('div.thd', {}, h('button.back', { type: 'button', 'data-k': 'tr-back', onclick: openTrash(false) }, icon('prev'), '메모'),
        h('h1', {}, '휴지통'),
        h('button.tbtn.red', {
          type: 'button', 'data-k': 'tr-empty', disabled: !bin.length,
          onclick: () => attach.confirm('휴지통을 비울까요?', [`메모 ${bin.length}건과 붙인 사진·파일이 지워집니다. 앱에서는 되살릴 수 없어요.`], '비우기', wipe(bin.map((m) => m.id)), true),
        }, '비우기')),
      h('p.thd-note', {}, '30일이 지나면 완전히 지워집니다.', h('br'), '× 는 지금 완전히 지웁니다.'),
      bin.map((m) => h('div.row.trow', {},
        h('div.tx', {}, h('b', {}, titleOf(m)), h('div.mt', {}, `${monthDay(localDate(new Date(m.trashedAt)))} 삭제, ${daysLeft(m, Date.now())}일 남음`)),
        h('button.tbtn.u', { type: 'button', 'data-k': `tr-r-${m.id}`, onclick: restore(m.id) }, '복구'),
        h('button.ib.red', {
          type: 'button', 'data-k': `tr-x-${m.id}`, 'aria-label': `${titleOf(m)} 완전 삭제`,
          onclick: () => attach.confirm('완전히 삭제할까요?', [`“${titleOf(m)}”과 붙인 사진·파일이 지워집니다. 앱에서는 되살릴 수 없어요.`], '완전 삭제', wipe([m.id]), true),
        }, icon('x')))),
      !bin.length && h('div.empty.small', {}, '휴지통이 비었습니다'),
    ];
  }
  const kindMenu = (pool) => () => {
    const item = (kind, label, count) => ({ key: `kf-${kind ?? 'all'}`, label, count, sel: ui.memoKind === kind, onclick: () => { ui.memoKind = kind; ctx.render(); } });
    attach.sheetMenu('메모 종류', null, [item(null, '전체', pool.length),
      ...KINDS.map(([kind, label]) => item(kind, label, pool.filter((m) => kindOf(m) === kind).length))]);
  };

  function screen(items, state) {
    if (ui.trash) return trashScreen();
    const memos = aliveMemos(store.memos());
    const binned = trashedMemos(store.memos()).length;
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
    const ofClient = chosen === null ? memos : memos.filter((m) => (m.client || NO_CLIENT) === chosen);
    const shown = ui.memoKind === null ? ofClient : ofClient.filter((m) => kindOf(m) === ui.memoKind);
    const none = memos.length > 0 && !shown.length && h('div.empty.small', {}, '이 조건에 맞는 메모가 없습니다');
    const tab = (label, v) => h('button', { type: 'button', 'data-k': `mf-${label}`, 'aria-pressed': String(chosen === v), onclick: () => { ui.memoClient = v; ctx.render(); } }, label);
    const sort = (label) => h('button', { type: 'button', 'data-k': `ms-${label}`, 'aria-pressed': String(ui.memoSort === label), onclick: () => { ui.memoSort = label; ctx.render(); } }, label);
    const pinned = byPinned(shown);
    const rest = newestFirst(shown.filter((m) => !m.pinnedAt));
    let content;
    if (!memos.length) {
      content = h('div.empty', {}, '아직 메모가 없습니다', h('br'), '상담 기록, 회의록, 아이디어를 남겨 보세요',
        h('button.tbtn', { type: 'button', 'data-k': 'memo-new', onclick: () => create() }, '새 메모'));
    } else if (chosen !== null) {
      const tasks = chosen === NO_CLIENT ? [] : alive(items).filter((t) => t.area === 'work' && t.client === chosen && !t.done)
        .sort((a, b) => String(dueOf(a) ?? '9').localeCompare(String(dueOf(b) ?? '9')));
      content = [
        pinned.length > 0 && [heading('고정 메모', `${pinned.length}건`), list(pinned, { full: true })],
        heading('메모', `${rest.length}건`), list(rest), none,
        tasks.length > 0 && [heading('할 일', `${tasks.length}건`), h('div', {}, tasks.map((t) => ctx.row(t, { client: false, date: true })))],
      ];
    } else if (ui.memoSort === '거래처별') {
      content = [...clients, ''].map((c) => {
        const group = pinnedFirst(shown.filter((m) => (m.client || '') === c));
        return group.length > 0 && [h('h3.cl', {}, h('span', {}, c || NO_CLIENT), h('small', {}, String(group.length))), list(group, { pin: true })];
      });
    } else if (pinned.length) {
      content = [heading('고정', String(pinned.length)), list(pinned), rest.length > 0 && [heading('메모', String(rest.length)), list(rest)]];
    } else content = list(rest);
    if (chosen === null) content = [content, none];
    return [
      h('div.hd', {}, h('div', {}, h('h1', {}, '메모'), h('p', {}, `메모 ${memos.length}건`)),
        h('div.r', {}, h('button.ib', { type: 'button', 'data-k': 'm-search', 'aria-label': '검색', onclick: search }, icon('search')), ctx.gear())),
      memos.length > 0 ? h('div.filter', {}, tab('전체', null), clients.map((c) => tab(c, c)), tab(NO_CLIENT, NO_CLIENT)) : h('div.rule.gap'),
      ctx.statusLine(state),
      chosen !== null && chosen !== NO_CLIENT && h('button.rename-link', { type: 'button', 'data-k': 'm-rename', onclick: () => ctx.renameClient(chosen) }, '거래처 이름 바꾸기'),
      memos.length > 0 && h('div.sort', {},
        h('button.kind', { type: 'button', 'data-k': 'm-kinds', 'aria-pressed': String(ui.memoKind !== null), onclick: kindMenu(ofClient) },
          `종류: ${ui.memoKind === null ? '전체' : kindLabel(ui.memoKind)} ▾`),
        chosen === null && [sort('최신순'), sort('거래처별')]),
      content,
      binned > 0 && h('button.more.trash', { type: 'button', 'data-k': 'm-trash', onclick: openTrash(true) }, icon('trash'), `휴지통 ${binned}건`),
    ];
  }

  return {
    screen, renderEditor, open, create, close, search, addFiles, pastePhotos,
    viewing: () => !!ed?.view, closeVersion,
    flush: () => persist(),
    isOpen: () => !!ed,
    openId: () => ed?.id,
    printData,
  };
}
