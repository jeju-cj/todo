// 뒤에 두었던 앱으로 돌아왔을 때 '첫 화면'(오늘)으로 되돌릴지 정한다.
export const AWAY_MS = 5 * 60 * 1000;
const PICKER_MS = 10 * 1000;

// away: {at, day} 가려진 때. busy: 편집·입력·창이 열려 있음.
// pickedAt: 마지막으로 파일 선택·카메라·공유로 나간 누름(돌아온 화면은 그대로 둔다).
export function shouldReopen(away, { now, today, busy, pickedAt = 0 }) {
  if (!away || busy) return false;
  if (pickedAt && away.at - pickedAt < PICKER_MS) return false;
  return now - away.at >= AWAY_MS || away.day !== today;
}
