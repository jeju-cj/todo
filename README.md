# 할 일 앱

폰·PC에서 함께 쓰는 설치형 웹 앱(PWA). 빌드 도구와 외부 라이브러리가 없다.
데이터는 기기(브라우저)에 저장하고, 설정에서 GitHub 토큰을 넣으면 비공개 저장소의 `todos.json`과 합친다.
토큰이 없으면 아무 데도 요청을 보내지 않는다.

## 실행
이 폴더(`app`)에서:

    python -m http.server 8765 --bind 127.0.0.1

브라우저에서 http://localhost:8765 . 파일을 더블클릭해 열면 동작하지 않는다(ES 모듈).
폰에 설치하려면 HTTPS 주소(GitHub Pages)가 필요하다. 배포는 대표 승인 후에만 한다.
로컬에서 동기화까지 시험할 때는 설정의 파일 경로를 `todos-test.json`으로 바꾼다.

## 테스트 (Node 20 이상, 설치할 것 없음)

    node --test

가짜 fetch만 쓰며 네트워크 요청은 없다.

## 구조
| 경로 | 내용 |
|---|---|
| `src/core/` | 날짜, 반복 규칙, 항목 생성·완료·삭제, 보기 필터, 합치기 |
| `src/storage/store.js` | 기기 저장, 설정 |
| `src/sync/github.js`, `engine.js` | GitHub API, 동기화 흐름 |
| `src/ui/` | 화면 |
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

## 동작
- 오늘 탭: 지남·오늘·내일·이번 주. 메뉴의 오늘 숫자는 지남+오늘.
- 주간 띠의 날짜를 누르면 그날의 마감·반복 예정만 보고, 좌우로 밀면 앞뒤 주로 간다.
- + 버튼(PC는 N 키로도)으로 추가한다. 화면 모양은 `design\GUIDE.md`(v2)를 따른다.
- 반복 항목은 완료하면 다음 날짜로 옮겨 가며 밀린 차례는 건너뛴다. 되돌리기는 알림(5초)에서 한다.
- 합치기는 항목 단위로 `updatedAt`이 큰 쪽. 삭제 표시는 30일 뒤 정리한다.
  30일 넘게 동기화하지 않은 기기는 그 사이 삭제된 항목을 다시 올릴 수 있다.

## 데이터와 토큰
- 실제 거래처·개인 데이터는 이 저장소에 넣지 않는다(`.gitignore`).
- 토큰과 할 일은 브라우저 localStorage에 암호화 없이 저장된다. `jeju-cj.github.io`의 다른 앱과
  저장 공간을 공유하므로, 그 주소에 출처를 모르는 코드를 올리지 않는다.
