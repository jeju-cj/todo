// 가짜 fetch만 쓴다. 구글에 실제 요청은 없다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { authUrl, GOOGLE_CLIENT_ID, readReturn } from '../src/sync/google-auth.js';

const NOW = Date.parse('2026-12-23T10:00:00+09:00');
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

test('로그인 주소: 토큰 방식, 앱 전용 공간 권한 하나, state', () => {
  const u = new URL(authUrl({ clientId: GOOGLE_CLIENT_ID, redirectUri: 'https://jeju-cj.github.io/todo/', state: 'abc' }));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const q = Object.fromEntries(u.searchParams);
  assert.equal(q.response_type, 'token');
  assert.equal(q.scope, SCOPE);
  assert.equal(q.state, 'abc');
  assert.equal(q.redirect_uri, 'https://jeju-cj.github.io/todo/');
  assert.match(q.client_id, /\.apps\.googleusercontent\.com$/);
  assert.equal(q.prompt, undefined);
  const s = new URL(authUrl({ clientId: 'x', redirectUri: 'r', state: 's', silent: true, hint: 'a@example.com' })).searchParams;
  assert.equal(s.get('prompt'), 'none');
  assert.equal(s.get('login_hint'), 'a@example.com');
});

test('돌아온 주소: state가 맞을 때만 받아들인다', () => {
  const hash = `#access_token=tok&token_type=Bearer&expires_in=3599&state=abc`;
  assert.deepEqual(readReturn(hash, 'abc', NOW), { token: 'tok', expiresAt: NOW + 3599000 });
  assert.deepEqual(readReturn('#error=interaction_required&state=abc', 'abc', NOW), { error: 'interaction_required' });
  for (const [h, saved] of [[hash, 'zzz'], [hash, ''], [hash, null], ['', 'abc'], ['#add', 'abc'], ['#access_token=tok', 'abc']]) {
    assert.equal(readReturn(h, saved, NOW), null, `${h} / ${saved}`);
  }
});
