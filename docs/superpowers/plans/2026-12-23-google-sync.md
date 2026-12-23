# 구글 드라이브 동기화 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 토큰 동기화는 그대로 두고, '구글로 로그인'으로 본인 드라이브에 동기화하는 길을 더한다.

**Architecture:** `engine.js`·`extras.js`·`files.js`가 `github.js`를 직접 부르는 대신 연결 종류에 맞는 원격 모듈(`pull/push/upload/download/removeFile`)을 받아 쓴다. 구글 쪽은 `drive.js`(Drive v3)와 `google-auth.js`(화면 이동 로그인)가 맡는다.

**Tech Stack:** ES modules, `node --test`(가짜 fetch만), 외부 라이브러리 없음.

**Spec:** `docs/superpowers/specs/2026-12-23-google-sync-design.md`

## Global Constraints

- 외부 스크립트·라이브러리 금지, 인라인 스크립트 금지, `innerHTML` 금지.
- GitHub 연결의 동작과 저장 형식은 바꾸지 않는다. 기존 시험 101개가 고치지 않고 통과한다.
- 권한은 `https://www.googleapis.com/auth/drive.appdata` 하나. CSP `connect-src`에는 `https://www.googleapis.com`만 더한다.
- 구글 토큰은 `jejucj.todo.google` 키에만 둔다. 오류 문구·백업 파일에 넣지 않는다.
- `GOOGLE_CLIENT_ID`가 빈 문자열이면 구글 관련 화면이 전혀 보이지 않는다.
- `main` 게시는 매번 사용자 승인 후. 게시 때 `sw.js` VERSION과 `tests/motion.test.js`를 함께 올린다.
- 커밋 전에 `ghp_`·`github_pat_` 검사. 커밋 작성자는 `jeju-cj`.

## Review Focus

1. 두 기기가 거의 동시에 저장해 한쪽이 덮였을 때 → 덮인 기기의 다음 동기화에서 할 일·메모가 되살아난다.
2. 두 기기가 처음에 같은 이름의 파일을 각각 만들었을 때 → 가장 오래된 것을 함께 쓰고 양쪽 내용이 남는다.
3. GitHub에서 쓰던 기기를 구글로 바꿀 때 → 메모·설정·기기에 있는 사진까지 드라이브에 올라간다.
4. 로그인이 만료된 채 입력했을 때 → 기기에 남고, 다시 연결하면 올라간다. 자동 갱신은 반복하지 않는다.
5. 안드로이드 앱의 `#add`나 다른 `#` 주소, 위조된 `state` → 로그인 결과로 받아들이지 않는다.

---

### Task 1: 로그인 모듈과 실제 계정 시험 쪽

**Files:** Create `src/sync/google-auth.js`, `google-test.html`, `src/google-test.js`, `tests/google.test.js`

**Interfaces — Produces:**
- `GOOGLE_CLIENT_ID: string`
- `authUrl({ clientId, redirectUri, state, silent = false, hint = '' }) → string`
- `readReturn(hash, savedState, now) → { token, expiresAt } | { error } | null` (null = 구글에서 돌아온 것이 아님)

- [ ] 시험: `authUrl`에 `response_type=token`, `drive.appdata`, `state`; `silent`면 `prompt=none`과 `login_hint`. `readReturn`: 맞는 state면 `expiresAt = now + expires_in*1000`; state가 다르거나 저장된 state가 없거나 `''`, `#add`면 null; `error=interaction_required`는 `{error}`.
- [ ] 실패 확인 → 구현 → 통과.
- [ ] 시험 쪽: 로그인 → 앱 전용 공간에 시험 파일 하나를 만들고 읽고 지운 결과를 화면에 글자로 보인다. 주소의 `#`는 바로 지운다.
- [ ] 커밋.
- [ ] **클라이언트 ID를 받으면**: 값을 넣고, 승인받아 게시한 뒤 사용자가 `google-test.html`에서 확인한다. 실패하면 게시를 더 하지 않고 설계를 다시 상의한다. ID를 기다리는 동안 Task 2~5는 계속한다.

### Task 2: 드라이브 원격

**Files:** Create `src/sync/drive.js`; Test `tests/google.test.js`

**Interfaces — Produces:** `github.js`와 같은 `pull(fetchFn,{token,path,etag,list})`, `push(fetchFn,{token,path,doc,sha})`, `upload(fetchFn,{token,path,base64})`, `download`, `removeFile`, 그리고 `accountEmail(fetchFn,token) → string`. `sha`와 `etag`는 `headRevisionId`. 오류는 `SyncError`.

- [ ] 가짜 Drive(목록·읽기·만들기·고치기·지우기)를 만들고 시험: 없으면 `{type:'missing'}`; 만들고 다시 읽기(한글 유지); 같은 etag면 `unchanged`이고 내용을 내려받지 않음; 내가 읽은 뒤 바뀌면 `{type:'conflict'}`; 같은 이름이 둘이면 `createdTime`이 이른 것; 없는 파일 지우기는 조용히 성공; 401 → `auth` '구글에 다시 연결해 주세요'; 403 `storageQuotaExceeded` → '드라이브 용량이 가득 찼어요'; 깨진 JSON·다른 schema는 덮어쓰지 않음; 오류 문구에 토큰 없음; 요청 주소는 `https://www.googleapis.com/`만.
- [ ] 실패 확인 → 구현 → 통과 → 커밋.

### Task 3: 연결 종류에 따라 원격 고르기

**Files:** Create `src/sync/remote.js`; Modify `src/storage/store.js`, `src/sync/engine.js`, `src/sync/extras.js`, `src/ui/files.js`; Test `tests/google.test.js`

**Interfaces — Produces:**
- `store.config() → { provider: 'github'|'google'|'', token, path, device }` — GitHub 토큰이 있으면 `github`, 아니고 구글 저장값이 있으면 `google`(`token`은 만료돼도 그 값).
- `store.google() → { token, expiresAt, email } | null`, `store.setGoogle(value | null)`
- `remoteFor(cfg)` → `github.js` 또는 `drive.js` 모듈

- [ ] 시험: 두 기기가 가짜 Drive로 할 일·메모·설정·첨부를 주고받음; Review Focus 1(할 일, 메모 각각)·2; GitHub 토큰이 있으면 Drive 요청 0건; `google`이면 `gcal.json`을 읽지 않음.
- [ ] 실패 확인 → 구현 → 전체 통과 → 커밋.

### Task 4: 연결, 끊기, 계정 바꾸기

**Files:** Create `src/sync/connect.js`; Test `tests/google.test.js`

**Interfaces — Produces:**
- `connectGoogle({ store, blobs }, { token, expiresAt, email }, { confirmSwitch }) → Promise<boolean>`
- `disconnectGoogle(store)`
- `shouldRenew(google, { now, lastTried, online }) → boolean` (만료됐고, 온라인이고, 마지막 시도가 1시간 넘게 전)

- [ ] 시험: 처음 연결하면 원격 표시(sha·etag·memos base)를 비우고 설정을 올릴 대상으로, 기기에 사본이 있는 첨부를 대기로 표시(Review Focus 3); 같은 계정 재연결은 대기 목록 유지; 다른 email이면 `confirmSwitch`를 부르고 false면 연결하지 않음(끊은 뒤에도 마지막 email을 기억); 끊어도 할 일·메모는 남음; `shouldRenew` 경계(Review Focus 4).
- [ ] 실패 확인 → 구현 → 통과 → 커밋.

### Task 5: 화면과 마무리

**Files:** Modify `src/ui/app.js`, `src/ui/memo.js`, `src/main.js`, `index.html`, `styles.css`, `sw.js`, `tests/motion.test.js`, `README.md`; Create `privacy.html`

- [ ] `main.js`: 앱 시작 전에 `readReturn`(Review Focus 5), 주소의 `#` 지우기, `connectGoogle`; 필요하면 조용한 갱신(`shouldRenew`).
- [ ] 설정: 시안 ①②의 '동기화' 영역. 'GitHub 토큰으로 연결'은 접어 두고 토큰이 있으면 펼침. 구글 연결에서는 파일 경로·토큰 안내·구글 일정·메모 '이전 버전'을 숨김.
- [ ] 상단 알림: 구글 `auth`면 '구글 연결이 끊겼어요 · 다시 연결'(시안 ③).
- [ ] `privacy.html`(무엇을 어디에 저장하는지), CSP, `sw.js` SHELL·VERSION, README, 시험쪽(`google-test.*`)은 확인이 끝났으면 삭제.
- [ ] `node --test` 전체 통과. Playwright(가짜 Drive, 390×780): 로그인 돌아오기 → 동기화 → 만료 표시 → 다시 연결, GitHub 기기 화면 변화 없음. 캡처를 사용자에게 보낸다.
- [ ] 커밋·브랜치 푸시. 게시 여부를 묻는다.
