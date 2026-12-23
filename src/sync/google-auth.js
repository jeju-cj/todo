// 외부 스크립트 없이 구글 로그인 화면으로 이동했다가 토큰을 받아 돌아온다. 서버가 없어 토큰은 약 1시간 간다.
// 클라이언트 ID는 비밀이 아니다. 비우면 앱에서 구글 관련 화면이 사라진다.
export const GOOGLE_CLIENT_ID = '678833019159-rvqhfedoe01ahhgiqvn44k60k2shm2n1.apps.googleusercontent.com';
// 실제 계정 확인(google-test.html)이 끝나기 전에는 앱 화면에 내보내지 않는다.
export const GOOGLE_ENABLED = false;
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

export function authUrl({ clientId, redirectUri, state, silent = false, hint = '' }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'token', scope: SCOPE, state });
  if (silent) q.set('prompt', 'none');
  else if (!hint) q.set('prompt', 'select_account'); // 처음이거나 끊은 뒤에는 계정을 고르게 한다
  if (hint) q.set('login_hint', hint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

// null이면 우리가 보낸 로그인에서 돌아온 것이 아니다.
export function readReturn(hash, savedState, now) {
  const q = new URLSearchParams(String(hash).replace(/^#/, ''));
  if (!savedState || q.get('state') !== savedState) return null;
  if (q.get('error')) return { error: q.get('error') };
  const token = q.get('access_token');
  return token ? { token, expiresAt: now + (Number(q.get('expires_in')) || 3600) * 1000 } : null;
}
