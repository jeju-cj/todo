// GitHub Contents API. 오류 메시지에는 상태 코드만 담는다(토큰·응답 본문을 넣지 않는다).
export const REPO_URL = 'https://api.github.com/repos/jeju-cj/todo-data/contents/';

export class SyncError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

export function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function decodeBase64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function request(fetchFn, url, { token, headers, ...init }) {
  try {
    return await fetchFn(url, {
      ...init,
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...headers,
      },
    });
  } catch {
    throw new SyncError('offline', '연결할 수 없습니다');
  }
}

function fail(status) {
  if (status === 401 || status === 403) return new SyncError('auth', `토큰을 확인해 주세요 (${status})`);
  if (status === 404) return new SyncError('error', '저장소에 접근할 수 없습니다. 토큰의 저장소 선택을 확인해 주세요 (404)');
  return new SyncError('error', `GitHub 오류 (${status})`);
}

export async function pull(fetchFn, { token, path, etag }) {
  const res = await request(fetchFn, REPO_URL + path, { token, headers: etag ? { 'If-None-Match': etag } : {} });
  if (res.status === 304) return { type: 'unchanged' };
  if (res.status === 404) {
    // 비공개 저장소는 권한이 없어도 404라서, 저장소가 보이는지 따로 확인한다.
    const repo = await request(fetchFn, REPO_URL.replace('/contents/', ''), { token });
    if (repo.status !== 200) throw fail(repo.status);
    return { type: 'missing' };
  }
  if (res.status !== 200) throw fail(res.status);
  let body, doc;
  try {
    body = await res.json();
    if (body.encoding !== 'base64') throw new Error();
    doc = JSON.parse(decodeBase64(body.content));
  } catch {
    throw new SyncError('error', '원격 파일을 읽을 수 없어 덮어쓰지 않았습니다');
  }
  if (doc?.schema !== 1 || !Array.isArray(doc.items) || !doc.items.every((t) => t && typeof t === 'object')) {
    throw new SyncError('error', '원격 파일 형식이 달라 덮어쓰지 않았습니다');
  }
  return { type: 'ok', doc, sha: body.sha, etag: res.headers.get('etag') };
}

export async function push(fetchFn, { token, path, doc, sha, message }) {
  const res = await request(fetchFn, REPO_URL + path, {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: encodeBase64(JSON.stringify(doc, null, 1)), ...(sha ? { sha } : {}) }),
  });
  if (res.status === 409 || res.status === 422) return { type: 'conflict' };
  if (res.status !== 200 && res.status !== 201) throw fail(res.status);
  return { type: 'ok', sha: (await res.json()).content.sha };
}
