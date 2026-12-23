// 구글 드라이브의 앱 전용 공간. github.js와 같은 모양이라 engine·extras가 바꿔 쓴다.
// 파일 이름은 저장소의 경로를 그대로 쓰고, sha·etag 자리에는 버전 표시(headRevisionId)를 둔다.
import { SyncError } from './github.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FIELDS = 'id,headRevisionId';
const BOUNDARY = 'jejucj-todo-part';

async function request(fetchFn, url, { token, headers, timeout = 20000, ...init }) {
  try {
    return await fetchFn(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(timeout), headers: { Authorization: `Bearer ${token}`, ...headers } });
  } catch {
    throw new SyncError('offline', '연결할 수 없습니다');
  }
}

async function fail(res) {
  if (res.status === 401) return new SyncError('auth', '구글에 다시 연결해 주세요 (401)');
  let reason = '';
  try { reason = (await res.json()).error.errors[0].reason; } catch { /* 이유 없이 상태 코드만 */ }
  if (reason === 'storageQuotaExceeded') return new SyncError('error', '구글 드라이브 용량이 가득 찼어요');
  return new SyncError('error', `구글 드라이브 오류 (${res.status})`);
}
async function ok(res) {
  if (res.status < 200 || res.status >= 300) throw await fail(res);
  return res;
}

// 두 기기가 같은 이름을 각각 만들었으면 먼저 만든 것을 함께 쓴다.
async function find(fetchFn, token, name) {
  const q = new URLSearchParams({
    spaces: 'appDataFolder',
    q: `name='${name.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}' and trashed=false`,
    orderBy: 'createdTime',
    fields: `files(${FIELDS})`,
  });
  const res = await ok(await request(fetchFn, `${API}/files?${q}`, { token }));
  return (await res.json()).files[0] ?? null;
}

const content = (fetchFn, token, id) => request(fetchFn, `${API}/files/${id}?alt=media`, { token, timeout: 120000 });

async function create(fetchFn, token, name, part, timeout) {
  const body = `--${BOUNDARY}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n--${BOUNDARY}\r\n${part}\r\n--${BOUNDARY}--`;
  const res = await ok(await request(fetchFn, `${UPLOAD}?uploadType=multipart&fields=${FIELDS}`, {
    token, method: 'POST', timeout, headers: { 'Content-Type': `multipart/related; boundary=${BOUNDARY}` }, body,
  }));
  return res.json();
}

export async function pull(fetchFn, { token, path, etag, list = 'items' }) {
  const file = await find(fetchFn, token, path);
  if (!file) return { type: 'missing' };
  if (etag && etag === file.headRevisionId) return { type: 'unchanged' };
  const res = await ok(await content(fetchFn, token, file.id));
  let doc;
  try {
    doc = JSON.parse(await res.text());
  } catch {
    throw new SyncError('error', '원격 파일을 읽을 수 없어 덮어쓰지 않았습니다');
  }
  if (doc?.schema !== 1 || (list && (!Array.isArray(doc[list]) || !doc[list].every((t) => t && typeof t === 'object')))) {
    throw new SyncError('error', '원격 파일 형식이 달라 덮어쓰지 않았습니다');
  }
  return { type: 'ok', doc, sha: file.headRevisionId, etag: file.headRevisionId };
}

// 드라이브는 '바뀌었으면 거절'이 없어 저장 직전에 버전을 확인한다.
// 그 틈에 덮인 변경은 덮인 기기가 다음 동기화에서 합치며 다시 올린다.
export async function push(fetchFn, { token, path, doc, sha }) {
  const file = await find(fetchFn, token, path);
  if ((file?.headRevisionId ?? null) !== (sha ?? null)) return { type: 'conflict' };
  const json = JSON.stringify(doc, null, 1);
  if (!file) return { type: 'ok', sha: (await create(fetchFn, token, path, `Content-Type: application/json; charset=UTF-8\r\n\r\n${json}`)).headRevisionId };
  const res = await ok(await request(fetchFn, `${UPLOAD}/${file.id}?uploadType=media&fields=${FIELDS}`, {
    token, method: 'PATCH', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: json,
  }));
  return { type: 'ok', sha: (await res.json()).headRevisionId };
}

export async function download(fetchFn, { token, path }) {
  const file = await find(fetchFn, token, path);
  if (!file) throw new SyncError('error', '드라이브에 파일이 없어요');
  return ok(await content(fetchFn, token, file.id));
}
export async function upload(fetchFn, { token, path, base64 }) {
  if (await find(fetchFn, token, path)) return; // 첨부 파일은 바뀌지 않는다
  await create(fetchFn, token, path, `Content-Type: application/octet-stream\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64}`, 120000);
}
export async function removeFile(fetchFn, { token, path }) {
  const file = await find(fetchFn, token, path);
  if (!file) return;
  const res = await request(fetchFn, `${API}/files/${file.id}`, { token, method: 'DELETE' });
  if (res.status !== 404) await ok(res);
}

export async function accountEmail(fetchFn, token) {
  const res = await ok(await request(fetchFn, `${API}/about?fields=user(emailAddress)`, { token }));
  return (await res.json()).user.emailAddress;
}
