# 할 일 앱

폰·PC에서 함께 쓰는 설치형 웹 앱(PWA). 빌드 도구와 외부 라이브러리가 없다.
데이터는 기기(브라우저)에 저장하고, 설정에서 GitHub 토큰을 넣으면 비공개 저장소의 `todos.json`과 합친다.
토큰이 없으면 아무 데도 요청을 보내지 않는다.

다른 사람은 '구글로 로그인'으로 본인 드라이브의 앱 전용 공간에 동기화한다. 로그인은 약 1시간 가며, 앱을 열 때 한 번 조용히 갱신한다.
구글 연결에서는 메모 이전 버전, 구글 일정 보기, 채팅이 메모를 써 주는 기능을 쓸 수 없다.
개인정보 안내는 `privacy.html`.

## 안드로이드 설치 파일

`todo.apk`는 앱 주소를 브라우저 맞춤 탭으로 여는 작은 앱이다(소스 `apk/`, `apk/build.sh`).
서명 키는 저장소에 두지 않는다.

## 한마디 위젯

`widget/`는 문구만 보여 주는 안드로이드 위젯 앱이다. 문구를 고치면 `node widget/make-quotes.js`로
`quotes.txt`를 다시 만든다(위젯이 하루 한 번 받는다). 빌드 `widget/build.sh`, 시험 `widget/test.sh`.
설정은 위젯마다 따로 저장한다. 첫 빌드 때 Maven에서 android-all(약 140MB)을 `widget/.cache/`에 받는다.
설치 파일은 `hanmadi.apk`. 추가 글씨체(SIL OFL)는 `widget/fonts.sh`가 받는다.

## 실행
이 폴더(`app`)에서:

    python -m http.server 8765 --bind 127.0.0.1

브라우저에서 http://localhost:8765 . 파일을 더블클릭해 열면 동작하지 않는다(ES 모듈).
폰에 설치하려면 HTTPS 주소(GitHub Pages)가 필요하다. 배포는 대표 승인 후에만 한다.
로컬에서 동기화까지 시험할 때는 설정의 파일 경로를 `todos-test.json`으로 바꾼다.

## 화면 꾸미기
- 설정 > 테마 변경: 색상 5개와 화면 모드(자동·밝게·어둡게). 이 기기에만 저장한다. 첫 값은 기본+자동.
- 앱을 새로 켜면 오늘의 한마디가 1.5초 보인다(누르면 넘어감). 새로고침에는 안 뜨고, 설정에서 한마디를 끄면 안 뜬다.

## 테스트 (Node 20 이상, 설치할 것 없음)

    node --test

가짜 fetch만 쓰며 네트워크 요청은 없다.

## 구조
| 경로 | 내용 |
|---|---|
| `src/core/` | 날짜, 반복 규칙, 항목 생성·완료·삭제, 보기 필터, 합치기, 메모, 첨부, 공휴일, 구글 일정, 한마디 |
| `src/storage/store.js`, `blobs.js` | 기기 저장, 설정, 첨부 보관(IndexedDB) |
| `src/sync/github.js`, `engine.js`, `extras.js` | GitHub API, 할 일 동기화, 메모·설정·일정·첨부 |
| `src/sync/drive.js`, `remote.js`, `google-auth.js`, `connect.js` | 구글 드라이브 동기화와 로그인 |
| `src/ui/` | 화면 |
| `src/theme-boot.js` | 첫 그림 전에 테마 적용 |
| `styles.css`, `index.html` | 모양, 진입 |
| `sw.js`, `manifest.webmanifest`, `icons/` | 설치·오프라인 |

앱 파일을 추가하면 `sw.js`의 `SHELL`에 넣고, 배포할 때마다 `VERSION`을 올린다.

## todos.json을 함께 쓰는 쪽(Claude 채팅)이 지킬 것
- 고칠 때마다 `updatedAt`(ms)을 이전 값보다 크게. 삭제는 `deleted: true`(항목을 빼지 않는다).
- `createdAt`·`updatedAt`·`doneAt`은 ms 숫자, `due`·`lastDone`은 `YYYY-MM-DD`. 모르는 필드는 그대로 둔다.
- `repeat: "weekly"`의 요일은 `weekdays: [0~6]`(0=일). 없으면 마감일 요일 하나(+7).
  `repeat: "weekdays"`(평일)와는 다른 것이며 평일에는 `weekdays` 필드를 쓰지 않는다.
- `repeat: "monthly"`는 `monthDay`(원래 날짜 1~31)를 함께 둔다. 없는 달은 말일, 다음 달은 원래 날짜.
  마감일을 직접 옮기면 `monthDay`도 새 날짜로 바꾼다.
- 반복 완료: `done: false` 유지, `lastDone` = 오늘, `doneAt` 기록, `due` = 규칙상 이번 마감일과 오늘 **모두보다 뒤**인 첫 날.
- "오늘"은 한국 현지 날짜.

## 함께 쓰는 새 파일 (채팅 Duet에 알려 줄 형식)
모두 `todo-data` 저장소, `schema: 1`. 모르는 필드는 그대로 둔다. 파일 경로를 `todos-test.json`으로 바꾸면
`memos-test.json`, `settings-test.json`, `gcal-test.json`, `files-test/`를 쓴다.

- `todos.json` 항목에 늘어난 선택 필드: `attachments`(아래), `memoId`(원래 메모). 기존 필드는 그대로.
- `memos.json`: `{schema, updatedAt, memos:[{id, title, body, date, client, attachments, createdAt, updatedAt, deleted, source, trashedAt, nextContact, links}]}`
  - `date`는 `YYYY-MM-DD` 또는 null. `body`는 글자 그대로, 줄 앞 `## ` = 소제목, `- [ ] `·`- [x] ` = 체크.
  - 줄 전체가 `![사진](att:<첨부id>)`이면 본문 사진, 체크 줄 끝 `[→할 일](task:<id>)`는 보낸 표시. 지우거나 바꾸지 말 것. 줄 앞 `- ` = 글머리표.
  - 선택 필드 `kind`(`consult`·`meeting`·`idea`), `pinnedAt`(ms 또는 null).
  - 선택 필드 `links`(연결한 메모 id 배열). 고른 쪽에만 두며 반대 방향은 앱이 계산한다. 보존할 것.
  - 고칠 때 `updatedAt`(ms)을 더 크게, 삭제(휴지통)는 `deleted: true` + `trashedAt`(ms). `trashedAt`이 있는 메모는 빼거나 첨부를 지우지 말 것. 새 `id`는 겹치지 않는 문자열(영문·숫자·`-`).
  - 앱과 채팅이 동시에 고치면 진 쪽이 제목에 `(충돌 사본)`이 붙은 새 메모로 남는다.
- `attachments`: `[{id, name, type, size, path, addedAt, at, deleted}]`, 파일은 `files/<항목 id>/<첨부 id>.<확장자>`.
  채팅은 첨부를 만들지 않아도 된다. 배열은 그대로 보존할 것.
- `settings.json`: `{schema, updatedAt, startView: "오늘"|"업무"|"생활"|"메모", quote: true|false, calendars: {달력id: 켬}}`
- `gcal.json`(Apps Script가 만듦, 읽기 전용): `{schema, updatedAt, calendars:[{id,name}], events:[{id,title,start,end,allDay,location,calendarId,calendar}]}`
  `start`·`end`는 `YYYY-MM-DD`(종일, end 포함) 또는 `YYYY-MM-DDTHH:mm`(한국 시간). 설치는 `..\gcal\README.md`.

## 공휴일
`src/core/holidays.js`에 2026~2027년 표(출처는 파일 머리 주석). 2028년 것은 추가해야 한다. 임시공휴일은 자동 반영되지 않는다.
`briefing\briefing.js`에도 같은 표가 있다(`node briefing/test.js`가 같은지 확인).

## 동작
- 메모 탭: 자동 저장(1초), 거래처별, 메모에서 할 일 만들기. 규칙은 `design\MEMO2.md`.
  - 종류 필터(상담·회의록·아이디어·종류 없음, 거래처와 함께), 글머리표(`- `), 전체 복사, 주소 아래 '열기'.
  - '## 다음 연락일' 아래 첫 줄의 `12월 28일`·`12/28`·`2027-01-05`를 읽어 할 일을 제안한다(자동으로 만들지 않음).
  - 휴지통 30일: 메모 목록 맨 아래. 그동안 첨부 파일을 남기고, 30일이 지나면 완전 삭제 후 파일을 지운다(`design\MEMO3.md`).
  - 편집: 도구줄 위 되돌리기·다시(PC는 Ctrl+Z, Ctrl+Shift+Z)와 줄 위아래 옮기기. 되돌리기는 열려 있는 동안만이며 사진을 넣거나 지우면 비운다.
  - 메모 연결: 더보기에서 고르면 두 메모 아래에 서로 보인다.
  - 이전 버전: 더보기에서 연다. `memos.json`의 커밋 기록을 20개씩 읽는다(토큰·인터넷 필요, 첨부 파일은 되살리지 않는다).
  - 백업(설정): `memo-backup-YYYYMMDD.json`, 글만. 가져오기는 없는 것·완전히 지워진 것만 더한다. 파일은 암호화되지 않는다.
  - 본문 사진: 도구줄의 갤러리·카메라 버튼(PC는 둘 다 파일 창, 붙여넣기 가능). 메모당 20장, 첨부 5개와 따로 센다.
  - 템플릿(상담·회의록·아이디어), 고정(핀), 할 일로 보낸 줄 표시, 여러 단어 검색(모두 포함).
  - 거래처 이름 바꾸기·합치기: 메모 탭에서 거래처를 고르거나 설정의 "거래처 이름 관리".
- 첨부: 사진·PDF·문서, 파일당 10MB, 5개. 사진은 긴 변 1600px JPEG로 줄인다. 오프라인이면 대기 후 올린다.
  첨부 삭제를 저장하면(메모는 완전 삭제 때) 저장소의 파일도 지운다(저장소의 커밋 기록에는 남는다).
- 출력: 오늘·날짜 화면의 프린터 버튼(PC는 Ctrl+P). A4 세로 흑백.
- 오늘 탭: 지남·오늘·내일·이번 주. 메뉴의 오늘 숫자는 지남+오늘.
- 위 달력의 날짜를 누르면 그날 것만 본다. 아래로 끌거나 손잡이를 누르면 한 달로 펼쳐지고, 좌우로 밀면 접힘에서는 주,
  펼침에서는 달이 바뀐다. 펼친 칸에는 공휴일 이름과 표시(업무·생활·일정·메모)가 보이며, 캘린더 탭은 없다. 펼침 상태는 기기마다 기억한다(`design\EXPAND.md`).
- + 버튼(PC는 N 키로도)으로 추가한다. 화면 모양은 `design\GUIDE.md`(v2)를 따른다.
- 반복 항목은 완료하면 다음 날짜로 옮겨 가며 밀린 차례는 건너뛴다. 되돌리기는 알림(5초)에서 한다.
- 합치기는 항목 단위로 `updatedAt`이 큰 쪽. 삭제 표시는 30일 뒤 정리한다.
  30일 넘게 동기화하지 않은 기기는 그 사이 삭제된 항목을 다시 올릴 수 있다.

## 데이터와 토큰
- 실제 거래처·개인 데이터는 이 저장소에 넣지 않는다(`.gitignore`).
- 토큰과 할 일은 브라우저 localStorage에 암호화 없이 저장된다. `jeju-cj.github.io`의 다른 앱과
  저장 공간을 공유하므로, 그 주소에 출처를 모르는 코드를 올리지 않는다.

## 다시 열기
뒤에 두었다가 5분 이상 지나거나 날짜가 바뀐 뒤 돌아오면 설정의 '첫 화면'(기본 오늘)과 오늘 날짜로 돌아간다. 편집·설정·메뉴가 열려 있거나 입력 중, 파일 선택·카메라에서 돌아온 경우는 그대로 둔다.
