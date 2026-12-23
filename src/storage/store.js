// 기기 저장. 파일 경로(PATH)마다 따로 저장해 시험 데이터가 본 데이터에 섞이지 않게 한다.
// jeju-cj.github.io의 다른 앱과 저장 공간을 공유하므로 키에 접두어를 붙인다.
export const KEYS = {
  data: (path) => `jejucj.todo.data:${path}`,
  token: 'jejucj.todo.token',
  path: 'jejucj.todo.path',
  device: 'jejucj.todo.device',
};
export const DEFAULT_PATH = 'todos.json';
export const isValidPath = (p) => /^[\w-][\w.-]*(\/[\w-][\w.-]*)*\.json$/.test(p);
export const isValidToken = (t) => /^[A-Za-z0-9_]{10,255}$/.test(t);

export function createStore(storage) {
  const empty = () => ({ doc: { schema: 1, updatedAt: 0, items: [] }, pending: {}, rev: 0, sha: null, etag: null, lastSync: 0 });
  const config = () => ({
    token: storage.getItem(KEYS.token) || '',
    path: storage.getItem(KEYS.path) || DEFAULT_PATH,
    device: storage.getItem(KEYS.device) || '',
  });
  // 읽을 수 없는 데이터는 덮어쓰지 않고 오류를 낸다.
  function load(path = config().path) {
    const raw = storage.getItem(KEYS.data(path));
    if (raw === null) return empty();
    const state = JSON.parse(raw);
    if (state?.doc?.schema !== 1 || !Array.isArray(state.doc.items)) throw new Error('지원하지 않는 저장 형식');
    return state;
  }
  const save = (state, path = config().path) => storage.setItem(KEYS.data(path), JSON.stringify(state));
  return {
    config, load, save,
    items: () => load().doc.items,
    get: (id) => load().doc.items.find((t) => t.id === id),
    put(item, now = Date.now()) {
      const state = load();
      const i = state.doc.items.findIndex((t) => t.id === item.id);
      if (i < 0) state.doc.items.push(item); else state.doc.items[i] = item;
      state.pending[item.id] = ++state.rev;
      state.doc.updatedAt = now;
      save(state);
    },
    setSetting(name, value) {
      if (value) storage.setItem(KEYS[name], value); else storage.removeItem(KEYS[name]);
    },
    // 토큰이나 파일이 바뀌면 ETag를 버려 처음부터 다시 읽는다.
    forgetRemote() {
      const state = load();
      save({ ...state, sha: null, etag: null });
    },
  };
}
