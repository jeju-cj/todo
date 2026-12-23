// 시작 화면(오늘의 한마디)을 띄울지 정한다. 앱을 새로 켤 때만.
export const SPLASH_MS = 3000;
// 첫 화면으로 녹아드는 시간. 눌러 넘길 때는 짧게.
export const FADE_MS = 1000;
export const FADE_QUICK_MS = 350;
export const SEEN_KEY = 'jejucj.todo.splash';
// 안드로이드 앱 1.3이 위젯 +로 켤 때 붙이는 표시
export const ADD_HASH = '#add';

// seen: 이 창에서 이미 켠 적 있음. navType: 새로고침·되살리기에는 띄우지 않는다.
export function shouldSplash({ quoteOn, seen, hash, navType }) {
  return quoteOn && !seen && hash !== ADD_HASH && navType !== 'reload' && navType !== 'back_forward';
}
