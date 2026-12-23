// 뒤로 가기: 위에 뜬 화면 수만큼 history 칸을 쌓아 둔다. 뒤로 한 번에 맨 위 것 하나만 닫는다.
// 화면을 여닫는 곳은 sync()만 부르면 된다(쌓기·빼기는 여기서만 한다).
export function createBackStack({ history, count, closeTop }) {
  let queued = false;
  let going = false; // history.go()의 popstate를 기다리는 중
  let timer;
  const depth = () => history.state?.layers ?? 0;
  function run() {
    queued = false;
    if (going) return;
    const want = count();
    const have = depth();
    for (let n = have + 1; n <= want; n++) history.pushState({ layers: n }, '');
    if (want < have) {
      going = true;
      timer = setTimeout(arrived, 1000);
      history.go(want - have);
    }
  }
  function arrived() {
    clearTimeout(timer);
    going = false;
    run();
  }
  // 한 번의 동작에서 닫고 바로 여는 것은 모아서 한 번만 맞춘다.
  function sync() {
    if (queued) return;
    queued = true;
    queueMicrotask(run);
  }
  function pop() {
    if (going) return arrived();
    if (depth() < count()) closeTop();
    sync();
  }
  return { sync, pop };
}
