// 첨부. 항목·메모의 attachments: [{id,name,type,size,path,addedAt,at,deleted}]
import { companion } from './companion.js';

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_COUNT = 5;
export const PHOTO_SIDE = 1600;
const PHOTO = ['jpg', 'jpeg', 'png', 'webp', 'heic'];
const DOCS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'hwp', 'hwpx', 'txt', 'csv'];
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic',
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', hwp: 'application/x-hwp', hwpx: 'application/hwp+zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export const ACCEPT = [...PHOTO, ...DOCS].map((e) => `.${e}`).join(',');

export const extOf = (name) => (/\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1] ?? '').toLowerCase();
export const isAllowed = (name) => PHOTO.includes(extOf(name)) || DOCS.includes(extOf(name));
export const isPhoto = (att) => PHOTO.includes(extOf(att.name));
export const mimeOf = (name) => MIME[extOf(name)] ?? 'application/octet-stream';
export const liveAttachments = (record) => (Array.isArray(record?.attachments) ? record.attachments.filter((a) => a && !a.deleted) : []);

export function sizeText(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1048576).toFixed(1).replace(/\.0$/, '')}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}
export function kindText(name) {
  const e = extOf(name);
  return { xls: '엑셀', xlsx: '엑셀', doc: '워드', docx: '워드', ppt: '파워포인트', pptx: '파워포인트', hwp: '한글', hwpx: '한글' }[e]
    ?? (PHOTO.includes(e) ? '사진' : e.toUpperCase());
}

// 고른 파일 중 넣을 것과 안내 문구를 정한다. have = 지금 첨부 수
export function selectFiles(files, have) {
  const messages = [];
  const ok = [];
  let dropped = 0;
  for (const file of files) {
    if (!isAllowed(file.name)) messages.push(`“${file.name}”은 넣을 수 없는 형식이에요`);
    else if (have + ok.length >= MAX_COUNT) dropped++;
    else ok.push(file);
  }
  if (dropped) messages.push(`${MAX_COUNT}개까지만 넣었어요. ${dropped}개는 빠졌어요`);
  return { ok, messages };
}
// 크기는 (사진이면) 줄인 뒤에 잰다.
export const tooBig = (name, size) => (size > MAX_BYTES ? `“${name}”은 ${sizeText(size)}라 넣지 못했어요. 파일당 10MB까지예요` : '');

export const newAttachment = ({ name, size, type }, recordId, dataPath, { now = Date.now(), id = `a${now.toString(36)}${Math.random().toString(36).slice(2, 7)}` } = {}) => ({
  id, name, type: type || mimeOf(name), size,
  path: `${companion(dataPath, 'files')}${String(recordId).replace(/[^\w-]/g, '_')}/${id}.${extOf(name)}`,
  addedAt: now, at: now, deleted: false,
});

// 다른 곳에서 온 경로로 데이터 파일을 지우지 않도록 첨부 폴더 안인지 확인한다.
export function isFilePath(path, dataPath) {
  const dir = companion(dataPath, 'files');
  return typeof path === 'string' && path.startsWith(dir) && /^[\w-]+\/[\w-]+\.[a-z0-9]{1,5}$/.test(path.slice(dir.length));
}

// id별로 마지막에 바꾼(at) 쪽
export function mergeAttachments(a, b) {
  const map = new Map();
  for (const x of [...(a ?? []), ...(b ?? [])]) {
    const old = map.get(x.id);
    if (!old || (x.at ?? x.addedAt ?? 0) > (old.at ?? old.addedAt ?? 0)) map.set(x.id, x);
  }
  return [...map.values()].sort((x, y) => (x.addedAt ?? 0) - (y.addedAt ?? 0));
}
