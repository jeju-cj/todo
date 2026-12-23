// id별로 updatedAt이 큰 쪽이 이긴다. 한쪽에만 있는 항목은 남긴다.
import { mergeAttachments } from './attach.js';
import { KNOWN_FIELDS } from './items.js';

export const TOMBSTONE_MS = 30 * 86400000;
const stamp = (t) => Number(t.updatedAt) || 0;

// 진 쪽에만 있는 '모르는 필드'는 보존한다.
function keepUnknown(winner, loser) {
  const extra = Object.fromEntries(Object.entries(loser).filter(([k]) => !KNOWN_FIELDS.includes(k)));
  return { ...extra, ...winner };
}

export const purge = (items, now) => items.filter((t) => !(t.deleted && now - stamp(t) > TOMBSTONE_MS));

// ahead: 원격보다 로컬이 앞서 올려야 하는 id
export function mergeDocs(local, remote, now = Date.now()) {
  const mine = new Map(local.items.map((t) => [t.id, t]));
  const ahead = [];
  const items = remote.items.map((theirs) => {
    const ours = theirs.id === undefined ? undefined : mine.get(theirs.id);
    if (!ours) return theirs;
    mine.delete(theirs.id);
    const oursWins = stamp(ours) > stamp(theirs);
    const merged = oursWins ? keepUnknown(ours, theirs) : keepUnknown(theirs, ours);
    // 첨부는 두 기기에서 더한 것이 모두 남게 첨부 id별로 합친다.
    if (ours.attachments || theirs.attachments) merged.attachments = mergeAttachments(ours.attachments, theirs.attachments);
    if (oursWins || JSON.stringify(merged.attachments ?? []) !== JSON.stringify(theirs.attachments ?? [])) ahead.push(ours.id);
    return merged;
  });
  for (const t of purge([...mine.values()], now)) {
    items.push(t);
    ahead.push(t.id);
  }
  return {
    doc: { ...local, ...remote, schema: 1, updatedAt: Math.max(local.updatedAt || 0, remote.updatedAt || 0), items: purge(items, now) },
    ahead,
  };
}
