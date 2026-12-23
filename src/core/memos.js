// 메모: {id,title,body,date,client,attachments,createdAt,updatedAt,deleted,source}
// body는 줄 표시('## ', '- [ ] ', '- [x] ')를 쓰는 글자 그대로라 채팅에서도 읽고 쓸 수 있다.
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

export const isEmptyMemo = (m) => !String(m.title ?? '').trim() && !parseBody(m.body).some((l) => l.text.trim()) && !liveAttachments(m).length;

export const createMemo = (input, { now = Date.now(), id = newMemoId(now) } = {}) =>
  clean({ ...input, id, attachments: input.attachments ?? [], createdAt: now, updatedAt: now, deleted: false, source: 'app' });
export const editMemo = (memo, patch, { now = Date.now() } = {}) =>
  clean({ ...memo, ...patch, id: memo.id, updatedAt: stampAfter(memo, now) });

export function parseBody(body) {
  return String(body ?? '').split('\n').map((line) => {
    const check = /^- \[( |x|X)\] ?(.*)$/.exec(line);
    if (check) return { type: 'check', done: check[1] !== ' ', text: check[2] };
    if (line.startsWith('## ')) return { type: 'head', done: false, text: line.slice(3) };
    return { type: 'text', done: false, text: line };
  });
}
export const serializeBody = (lines) => lines.map((l) => (l.type === 'check' ? `- [${l.done ? 'x' : ' '}] ${l.text}`
  : l.type === 'head' ? `## ${l.text}` : l.text)).join('\n');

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
export function searchMemos(memos, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return newestFirst(aliveMemos(memos).filter((m) => [m.title, ...textLines(m), m.client].some((s) => String(s ?? '').toLowerCase().includes(q))));
}

const stamp = (m) => Number(m.updatedAt) || 0;
export const sameContent = (a, b) => ['title', 'body', 'date', 'client'].every((k) => (a[k] ?? '') === (b[k] ?? ''));
// 첨부 파일은 원본 메모에만 둔다(같은 파일을 두 메모가 가리키면 지울 때 함께 사라진다).
export const conflictCopy = (memo) => ({
  ...memo, id: `${memo.id}-c${stamp(memo).toString(36)}`, title: `${titleOf(memo)}${COPY_MARK}`, attachments: [], updatedAt: stamp(memo),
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
  for (const m of [...purge([...mine.values()], now), ...copies]) {
    memos.push(m);
    ahead.push(m.id);
  }
  return {
    doc: { ...local, ...remote, schema: 1, updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0), memos: purge(memos, now) },
    ahead,
  };
}
