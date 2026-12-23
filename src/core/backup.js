// 메모 백업 파일(글만. 파일 원본·휴지통·토큰·설정은 없다)
import { isFilePath, liveAttachments } from './attach.js';
import { isValidDate } from './dates.js';
import { stampAfter } from './items.js';
import { aliveMemos, isTrashed } from './memos.js';

export const BACKUP_TYPE = 'todo-memo-backup';
export const BACKUP_MAX = 10 * 1024 * 1024;
export const backupName = (date) => `memo-backup-${date.replaceAll('-', '')}.json`;
export const makeBackup = (memos, now = Date.now()) => ({
  type: BACKUP_TYPE, schema: 1, exportedAt: now,
  memos: aliveMemos(memos).map((m) => ({ ...m, attachments: liveAttachments(m) })),
});

const isId = (s) => typeof s === 'string' && /^[\w-]{1,80}$/.test(s);
const text = (s) => (typeof s === 'string' ? s : '');
const time = (n) => (Number.isFinite(n) && n > 0 ? n : 0);

export function readBackup(json) {
  let doc;
  try { doc = JSON.parse(json); } catch { throw new RangeError('백업 파일이 아니에요'); }
  if (doc?.type !== BACKUP_TYPE || !Array.isArray(doc.memos)) throw new RangeError('백업 파일이 아니에요');
  if (doc.schema !== 1) throw new RangeError('이 앱이 읽을 수 없는 백업 형식이에요');
  const seen = new Set();
  const memos = doc.memos.filter((m) => m && typeof m === 'object' && isId(m.id) && !seen.has(m.id) && !!seen.add(m.id));
  return { exportedAt: time(doc.exportedAt), memos };
}

// 없는 것과 완전히 지워진 것만 더한다. removed: 이 기기가 저장소에서 지운 파일 경로
export function planImport(current, backup, { dataPath, removed = {}, now = Date.now() }) {
  const have = new Map(current.map((m) => [m.id, m]));
  const add = [];
  let trashed = 0;
  let kept = 0;
  for (const raw of backup.memos) {
    const old = have.get(raw.id);
    if (old && isTrashed(old)) { trashed++; continue; }
    if (old && !old.deleted) { kept++; continue; }
    const gone = new Map((old?.attachments ?? []).filter((a) => a.deleted).map((a) => [a.id, a]));
    const attachments = (Array.isArray(raw.attachments) ? raw.attachments : [])
      .filter((a) => a && isId(a.id) && typeof a.name === 'string' && isFilePath(a.path, dataPath))
      .map((a) => gone.get(a.id) ?? (removed[a.path] ? { ...a, deleted: true, at: now } : { ...a, deleted: false }));
    const memo = {
      ...raw,
      title: text(raw.title), body: text(raw.body), client: text(raw.client),
      date: isValidDate(raw.date) ? raw.date : null,
      attachments,
      createdAt: time(raw.createdAt) || now,
      updatedAt: old ? stampAfter(old, now) : time(raw.updatedAt) || now,
      deleted: false, trashedAt: null,
      pinnedAt: time(raw.pinnedAt) || null,
      nextContact: isValidDate(raw.nextContact) ? raw.nextContact : null,
    };
    if (typeof memo.kind !== 'string') delete memo.kind;
    if (Array.isArray(memo.links)) memo.links = memo.links.filter(isId);
    else delete memo.links;
    add.push(memo);
  }
  return { add, trashed, kept };
}
