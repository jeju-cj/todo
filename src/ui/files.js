// 첨부 파일 다루기: 고른 파일 줄이기, 받아 두기, 열기·공유·내려받기.
import { extOf, isPhoto, mimeOf, PHOTO_SIDE, selectFiles, tooBig } from '../core/attach.js';
import { remoteFor } from '../sync/remote.js';
import { toBase64 } from '../sync/extras.js';

const inApp = () => /TodoApp\//.test(navigator.userAgent); // 안드로이드 앱 화면

// 사진은 긴 변 1600px JPEG로 줄인다(위치 정보도 함께 지워진다). 읽지 못하면 원본.
async function shrink(file, image = false) {
  if (!image && !isPhoto(file)) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export async function prepare(list, have) {
  const named = [...list].map((f) => (extOf(f.name) ? f : new File([f], `붙여넣은 사진.${f.type.split('/')[1] || 'png'}`, { type: f.type })));
  const { ok, messages } = selectFiles(named, have);
  const files = [];
  for (const file of ok) {
    const small = await shrink(file);
    const problem = tooBig(small.name, small.size);
    if (problem) messages.push(problem); else files.push(small);
  }
  return { files, messages };
}

// 본문 사진: 줄일 수 있는 그림은 photos, 못 줄이는 것(HEIC 등)은 others(첨부로)
export async function preparePhotos(list) {
  const photos = [];
  const others = [];
  const messages = [];
  for (const raw of list) {
    const file = extOf(raw.name) ? raw : new File([raw], `붙여넣은 사진.${raw.type.split('/')[1] || 'png'}`, { type: raw.type });
    const small = await shrink(file, raw.type.startsWith('image/'));
    if (small === file) { others.push(file); continue; }
    const problem = tooBig(small.name, small.size);
    if (problem) messages.push(problem); else photos.push(small);
  }
  return { photos, others, messages };
}

export function createFiles({ store, blobs }) {
  const urls = new Map();
  const typed = (blob, name) => new Blob([blob], { type: mimeOf(name) }); // 확장자로 정한 안전한 형식만
  const canFetch = () => !!store.config().token && navigator.onLine;

  async function get(att) {
    const local = await blobs.get(att.id);
    if (local) return local;
    if (!canFetch()) return null;
    const cfg = store.config();
    const res = await remoteFor(cfg).download((...a) => fetch(...a), { token: cfg.token, path: att.path });
    const blob = typed(await res.blob(), att.name);
    await blobs.put(att.id, blob);
    return blob;
  }
  async function url(att) {
    if (urls.has(att.id)) return urls.get(att.id);
    const blob = await get(att);
    if (!blob) return null;
    if (!urls.has(att.id)) urls.set(att.id, URL.createObjectURL(typed(blob, att.name)));
    return urls.get(att.id);
  }

  async function toApp(action, name, blob) {
    window.__todoFile = { action, name, type: mimeOf(name), data: await toBase64(blob) };
    location.href = 'todofile://send';
  }
  function save(name, href) {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  }
  // action: 'open' | 'share' | 'save'
  async function run(action, att) {
    const blob = await get(att);
    if (!blob) return false;
    if (inApp()) await toApp(action, att.name, blob);
    else if (action === 'share') {
      const file = new File([blob], att.name, { type: mimeOf(att.name) });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else save(att.name, await url(att));
    } else if (action === 'open' && (isPhoto(att) || ['pdf', 'txt'].includes(extOf(att.name)))) window.open(await url(att), '_blank', 'noopener');
    else save(att.name, await url(att));
    return true;
  }
  async function saveFile(name, blob) {
    if (inApp()) return toApp('save', name, blob);
    const href = URL.createObjectURL(blob);
    save(name, href);
    setTimeout(() => URL.revokeObjectURL(href), 10000);
  }
  // 앱 화면(WebView)에서 clipboard가 막히면 옛 방식으로.
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;opacity:0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    }
  }
  async function shareText(title, text) {
    if (inApp()) {
      window.__todoFile = { action: 'text', name: title, type: 'text/plain', data: text };
      location.href = 'todofile://send';
    } else if (navigator.share) await navigator.share({ title, text }).catch(() => {});
    else await navigator.clipboard.writeText(text);
    return inApp() || !!navigator.share;
  }
  return { get, url, run, shareText, saveFile, copy, canFetch, cached: (id) => urls.get(id) };
}
