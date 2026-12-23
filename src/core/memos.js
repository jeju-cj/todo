// 메모: {id,title,body,date,client,attachments,createdAt,updatedAt,deleted,source}
// body는 줄 표시('## ', '- [ ] ', '- [x] ')를 쓰는 글자 그대로라 채팅에서도 읽고 쓸 수 있다.
// 줄 전체가 '![설명](att:<첨부id>)'이면 본문 사진, 체크 줄 끝 '[→할 일](task:<id>)'는 할 일로 보낸 표시.
import { liveAttachments, mergeAttachments } from './attach.js';
import { isValidDate, localDate } from './dates.js';
import { stampAfter } from './items.js';
import { purge } from './merge.js';

export const COPY_MARK = ' (충돌 사본)';
export const newMemoId = (now = Date.now()) => `m${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const clean = (m) => ({
  ...m,
  title: String(m.title ?? '').trim(),
  body: String(m.body ?? '').replace(/\r\n?/g, '\n'),
  client: String(m.client ?? '').trim(),
  date: isValidDate(m.date) ? m.date : null,
});

export const isEmptyMemo = (m) => !String(m.title ?? '').trim() && !parseBody(m.body).some((l) => l.type === 'photo' || l.text.trim()) && !liveAttachments(m).length;

export const createMemo = (input, { now = Date.now(), id = newMemoId(now) } = {}) =>
  clean({ ...input, id, attachments: input.attachments ?? [], createdAt: now, updatedAt: now, deleted: false, source: 'app' });
export const editMemo = (memo, patch, { now = Date.now() } = {}) =>
  clean({ ...memo, ...patch, id: memo.id, updatedAt: stampAfter(memo, now) });

const PHOTO_LINE = /^!\[([^\]]*)\]\(att:([\w-]+)\)\s*$/;
const SENT = /\s*\[→할 일\]\(task:([\w-]+)\)\s*$/;

export function parseBody(body) {
  return String(body ?? '').split('\n').map((line) => {
    const check = /^- \[( |x|X)\] ?(.*)$/.exec(line);
    if (check) {
      const sent = SENT.exec(check[2]);
      return { type: 'check', done: check[1] !== ' ', text: sent ? check[2].slice(0, sent.index) : check[2], ...(sent && { task: sent[1] }) };
    }
    const photo = PHOTO_LINE.exec(line);
    if (photo) return { type: 'photo', done: false, text: '', id: photo[2], alt: photo[1] };
    if (line.startsWith('## ')) return { type: 'head', done: false, text: line.slice(3) };
    return { type: 'text', done: false, text: line };
  });
}
// 내용을 다 지운 줄에는 보낸 표시를 남기지 않는다.
export const serializeBody = (lines) => lines.map((l) => (l.type === 'check' ? `- [${l.done ? 'x' : ' '}] ${l.text}${l.task && l.text.trim() ? ` [→할 일](task:${l.task})` : ''}`
  : l.type === 'photo' ? `![${l.alt ?? '사진'}](att:${l.id})` : l.type === 'head' ? `## ${l.text}` : l.text)).join('\n');
export const photoIds = (m) => parseBody(m.body).filter((l) => l.type === 'photo').map((l) => l.id);
// 공유 글에는 내부 표시를 내보내지 않는다.
export const shareBody = (body) => serializeBody(parseBody(body).map((l) => (l.type === 'photo' ? { type: 'text', text: '(사진)' } : { ...l, task: undefined })));

/* ---------- 본문 고치기(화면은 ui/memo.js) ---------- */
export const PHOTO_MAX = 20;
const textLine = (text = '') => ({ type: 'text', done: false, text });
const emptyText = (l) => !!l && l.type === 'text' && !l.text;

// at: {line, caret} 또는 null(커서를 둔 적 없음). focus = 마지막 사진 아래 빈 글 줄
export function insertPhotos(lines, at, ids) {
  const out = [...lines];
  const photos = ids.map((id) => ({ type: 'photo', done: false, text: '', id, alt: '사진' }));
  let start = out.length;
  let remove = 0;
  let before = [];
  let after = [];
  const line = at && out[Math.min(at.line, out.length - 1)];
  if (!line) {
    if (emptyText(out.at(-1))) { start = out.length - 1; remove = 1; }
  } else {
    const i = Math.min(at.line, out.length - 1);
    const caret = Math.max(0, Math.min(at.caret ?? line.text.length, line.text.length));
    start = i + 1;
    if (line.type === 'text') {
      if (!line.text) { start = i; remove = 1; } else if (caret === 0) start = i;
      else if (caret < line.text.length) {
        start = i;
        remove = 1;
        before = [textLine(line.text.slice(0, caret))];
        after = [textLine(line.text.slice(caret))];
      }
    }
  }
  const rest = [...after, ...out.slice(start + remove)];
  const gap = emptyText(rest[0]) ? [] : [textLine()];
  out.splice(start, remove, ...before, ...photos, ...gap, ...after);
  return { lines: out, focus: start + before.length + photos.length };
}

export const TEMPLATES = {
  consult: { label: '상담', heads: ['만난 사람', '용건', '요청·불만', '우리가 말한 것', '다음 할 일', '다음 연락일'], checks: ['다음 할 일'] },
  meeting: { label: '회의록', heads: ['회의명·참석', '안건', '결정', '미정·확인 필요', '할 일 (담당·기한)'], checks: ['할 일 (담당·기한)'] },
  idea: { label: '아이디어', heads: ['한 줄 요약', '거래처·품목', '계기', '확인할 것', '첫 행동'], checks: ['첫 행동'] },
};
export const templateLines = (kind) => TEMPLATES[kind].heads.flatMap((head) => [
  { type: 'head', done: false, text: head },
  TEMPLATES[kind].checks.includes(head) ? { type: 'check', done: false, text: '' } : textLine(),
]);
export function templateTitle(kind, client, date) {
  if (kind === 'consult') return client ? `${client} 상담` : '상담';
  if (kind === 'meeting') return `회의록 ${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
  return TEMPLATES[kind].label;
}
export const isBlankBody = (lines) => lines.every((l) => l.type === 'text' && !l.text.trim());

// 할 일을 저장한 뒤 그 줄에 표시를 붙인다. source: {line, text, prev} (prev = 다시 보낼 때의 옛 표시)
export function markSent(lines, source, taskId) {
  const same = (l) => !!l && l.type === 'check' && l.text.trim() === source.text;
  let i = same(lines[source.line]) && (!lines[source.line].task || lines[source.line].task === source.prev) ? source.line : -1;
  if (i < 0) i = lines.findIndex((l) => same(l) && !l.task);
  if (i < 0) return null;
  return lines.map((l, k) => (k === i ? { ...l, task: taskId } : l));
}

/* ---------- 고정 ---------- */
export const byPinned = (memos) => [...memos].filter((m) => m.pinnedAt).sort((a, b) => b.pinnedAt - a.pinnedAt);
export const pinnedFirst = (memos) => [...byPinned(memos), ...newestFirst(memos.filter((m) => !m.pinnedAt))];
// 고정 메모의 미리보기: 소제목을 뺀 글. 제목이 없으면 제목으로 쓴 첫 줄은 뺀다.
export function pinPreview(m) {
  const lines = parseBody(m.body).filter((l) => l.type !== 'head').map((l) => l.text.trim()).filter(Boolean);
  const used = String(m.title || '').trim() ? -1 : lines.indexOf(titleOf(m));
  return lines.filter((_, i) => i !== used).join('\n');
}

/* ---------- 검색 강조 ---------- */
// 맞은 구간을 합쳐 [{text, hit}]로 나눈다.
export function markRanges(text, words) {
  const s = String(text);
  const lower = s.toLowerCase();
  const found = [];
  for (const w of words) for (let i = lower.indexOf(w); w && i >= 0; i = lower.indexOf(w, i + 1)) found.push([i, i + w.length]);
  found.sort((a, b) => a[0] - b[0]);
  const out = [];
  let at = 0;
  for (let k = 0; k < found.length; k++) {
    let [from, to] = found[k];
    while (found[k + 1] && found[k + 1][0] <= to) to = Math.max(to, found[++k][1]);
    if (from > at) out.push({ text: s.slice(at, from), hit: false });
    out.push({ text: s.slice(from, to), hit: true });
    at = to;
  }
  if (at < s.length) out.push({ text: s.slice(at), hit: false });
  return out;
}
export function searchPreview(m, words) {
  const has = (s) => words.some((w) => s.toLowerCase().includes(w));
  const preview = previewOf(m);
  return has(preview) ? preview : textLines(m).find(has) ?? preview;
}

// 삭제 표시는 30일 뒤 정리하되, 살아 있는 본문(충돌 사본)이 보여 주는 사진의 첨부 정보가 있으면 남긴다.
export function purgeMemos(memos, now) {
  const shown = new Set(memos.filter((m) => !m.deleted).flatMap(photoIds));
  const kept = new Set(purge(memos, now));
  return memos.filter((m) => kept.has(m) || (m.attachments ?? []).some((a) => shown.has(a.id)));
}

const textLines = (m) => parseBody(m.body).map((l) => l.text.trim()).filter(Boolean);
export const titleOf = (m) => String(m.title || '').trim() || textLines(m)[0] || (liveAttachments(m)[0]?.name ?? '제목 없음');
export function previewOf(m) {
  const lines = parseBody(m.body).filter((l) => l.type !== 'head').map((l) => l.text.trim()).filter(Boolean);
  if (String(m.title || '').trim()) return lines[0] ?? textLines(m)[0] ?? '';
  return textLines(m)[1] ?? '';
}
// 화면에 쓰는 날짜: 정한 날짜, 없으면 고친 날
export const shownDate = (m) => m.date ?? localDate(new Date(m.updatedAt || m.createdAt || 0));
export const aliveMemos = (memos) => memos.filter((m) => m && !m.deleted);
export const newestFirst = (memos) => [...memos].sort((a, b) => shownDate(b).localeCompare(shownDate(a)) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
export const memosOn = (memos, date) => aliveMemos(memos).filter((m) => m.date === date).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
export const searchWords = (query) => query.trim().toLowerCase().split(/\s+/).filter(Boolean);
export function searchMemos(memos, query) {
  const words = searchWords(query);
  if (!words.length) return [];
  return newestFirst(aliveMemos(memos).filter((m) => {
    const fields = [m.title, ...textLines(m), m.client].map((s) => String(s ?? '').toLowerCase());
    return words.every((w) => fields.some((s) => s.includes(w)));
  }));
}

const stamp = (m) => Number(m.updatedAt) || 0;
export const sameContent = (a, b) => ['title', 'body', 'date', 'client'].every((k) => (a[k] ?? '') === (b[k] ?? ''));
// 첨부 파일은 원본 메모에만 둔다(같은 파일을 두 메모가 가리키면 지울 때 함께 사라진다).
export const conflictCopy = (memo) => ({
  ...memo, id: `${memo.id}-c${stamp(memo).toString(36)}`, title: `${titleOf(memo)}${COPY_MARK}`, attachments: [], pinnedAt: null, updatedAt: stamp(memo),
});

// 두 기기에서 같은 메모를 고쳤으면 진 쪽을 "(충돌 사본)"으로 남긴다.
// pending: 이 기기에서 아직 올리지 않은 id, base: 마지막으로 맞춘 원격 updatedAt
export function mergeMemos(local, remote, { pending = {}, base = {}, now = Date.now() } = {}) {
  const mine = new Map(local.memos.map((m) => [m.id, m]));
  const ids = new Set([...local.memos, ...remote.memos].map((m) => m.id));
  const memos = [];
  const copies = [];
  const ahead = [];
  for (const theirs of remote.memos) {
    const ours = mine.get(theirs.id);
    if (!ours) { memos.push(theirs); continue; }
    mine.delete(theirs.id);
    const oursWins = stamp(ours) > stamp(theirs);
    const [winner, loser] = oursWins ? [ours, theirs] : [theirs, ours];
    const merged = { ...loser, ...winner };
    if (ours.attachments || theirs.attachments) merged.attachments = mergeAttachments(ours.attachments, theirs.attachments);
    const both = ours.id in pending && stamp(theirs) !== base[ours.id] && stamp(ours) !== stamp(theirs);
    if (both && !loser.deleted && !sameContent(ours, theirs)) {
      const copy = conflictCopy(loser);
      if (!ids.has(copy.id)) copies.push(copy);
    }
    memos.push(merged);
    if (oursWins || JSON.stringify(merged.attachments ?? []) !== JSON.stringify(theirs.attachments ?? [])) ahead.push(merged.id);
  }
  for (const m of [...purgeMemos([...mine.values(), ...memos], now).filter((x) => mine.has(x.id)), ...copies]) {
    memos.push(m);
    ahead.push(m.id);
  }
  return {
    doc: { ...local, ...remote, schema: 1, updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0), memos: purgeMemos(memos, now) },
    ahead,
  };
}
