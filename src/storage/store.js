// 기기 저장. 파일 경로(PATH)마다 따로 저장해 시험 데이터가 본 데이터에 섞이지 않게 한다.
// jeju-cj.github.io의 다른 앱과 저장 공간을 공유하므로 키에 접두어를 붙인다.
export const KEYS = {
  data: (path) => `jejucj.todo.data:${path}`,
  token: 'jejucj.todo.token',
  google: 'jejucj.todo.google',
  googleEmail: 'jejucj.todo.google-email', // 끊은 뒤에도 남겨, 다른 계정이면 묻는다
  path: 'jejucj.todo.path',
  device: 'jejucj.todo.device',
  backupAt: 'jejucj.todo.backup',
};
export const DEFAULT_PATH = 'todos.json';
export const START_VIEWS = ['오늘', '업무', '생활', '메모'];
// 파일 경로마다 따로 두는 메모·공유 설정·구글 일정·첨부 상태
const BOXES = {
  memos: () => ({ doc: { schema: 1, updatedAt: 0, memos: [] }, pending: {}, base: {}, rev: 0, sha: null, etag: null }),
  settings: () => ({ doc: { schema: 1, updatedAt: 0 }, pending: false, sha: null, etag: null }),
  gcal: () => ({ doc: null, etag: null, state: '' }), // doc이 null이면 gcal.json이 없거나 아직 읽지 않음
  english: () => ({ doc: null, etag: null, state: '' }), // 오늘의 영어(english.json, 피클이 올림). 읽기만
  chinese: () => ({ doc: null, etag: null, state: '' }), // 오늘의 중국어(chinese.json). 읽기만
  files: () => ({ state: {}, removed: {} }),
};
export const isValidPath = (p) => /^[\w-][\w.-]*(\/[\w-][\w.-]*)*\.json$/.test(p);
export const isValidToken = (t) => /^[A-Za-z0-9_]{10,255}$/.test(t);

export function createStore(storage) {
  const empty = () => ({ doc: { schema: 1, updatedAt: 0, items: [] }, pending: {}, rev: 0, sha: null, etag: null, lastSync: 0 });
  // 구글 로그인 값 { token, expiresAt, email }. 만료돼도 지우지 않아 '다시 연결'을 알린다.
  const google = () => {
    try { return JSON.parse(storage.getItem(KEYS.google)) || null; } catch { return null; }
  };
  const setGoogle = (value) => (value ? storage.setItem(KEYS.google, JSON.stringify(value)) : storage.removeItem(KEYS.google));
  // 한 기기는 연결 하나. GitHub 토큰이 있으면 그것을 쓴다.
  const config = () => {
    const own = storage.getItem(KEYS.token) || '';
    const linked = own ? null : google();
    return {
      provider: own ? 'github' : linked ? 'google' : '',
      token: own || linked?.token || '',
      path: storage.getItem(KEYS.path) || DEFAULT_PATH,
      device: storage.getItem(KEYS.device) || '',
    };
  };
  // 읽을 수 없는 데이터는 덮어쓰지 않고 오류를 낸다.
  function load(path = config().path) {
    const raw = storage.getItem(KEYS.data(path));
    if (raw === null) return empty();
    const state = JSON.parse(raw);
    if (state?.doc?.schema !== 1 || !Array.isArray(state.doc.items)) throw new Error('지원하지 않는 저장 형식');
    return state;
  }
  const save = (state, path = config().path) => storage.setItem(KEYS.data(path), JSON.stringify(state));
  const boxKey = (name, path) => `jejucj.todo.${name}:${path}`;
  function box(name, path = config().path) {
    const raw = storage.getItem(boxKey(name, path));
    return raw === null ? BOXES[name]() : { ...BOXES[name](), ...JSON.parse(raw) };
  }
  const saveBox = (name, value, path = config().path) => storage.setItem(boxKey(name, path), JSON.stringify(value));
  // 읽지 못해도 화면은 떠야 하는 설정값
  const shared = () => {
    try { return box('settings').doc; } catch { return {}; }
  };
  return {
    config, load, save, box, saveBox, shared, google, setGoogle,
    googleEmail: () => storage.getItem(KEYS.googleEmail) || '',
    setGoogleEmail: (value) => storage.setItem(KEYS.googleEmail, value),
    backupAt: () => Number(storage.getItem(KEYS.backupAt)) || 0,
    memos: () => box('memos').doc.memos,
    getMemo: (id) => box('memos').doc.memos.find((m) => m.id === id),
    putMemo(memo, now = Date.now()) {
      const b = box('memos');
      const i = b.doc.memos.findIndex((m) => m.id === memo.id);
      if (i < 0) b.doc.memos.push(memo); else b.doc.memos[i] = memo;
      b.pending[memo.id] = ++b.rev;
      b.doc.updatedAt = now;
      saveBox('memos', b);
    },
    // 여러 건을 한 번에 읽고 한 번에 쓴다(거래처 이름 바꾸기).
    putMemos(list, now = Date.now()) {
      if (!list.length) return;
      const b = box('memos');
      for (const memo of list) {
        const i = b.doc.memos.findIndex((m) => m.id === memo.id);
        if (i < 0) b.doc.memos.push(memo); else b.doc.memos[i] = memo;
        b.pending[memo.id] = ++b.rev;
      }
      b.doc.updatedAt = now;
      saveBox('memos', b);
    },
    putAll(list, now = Date.now()) {
      if (!list.length) return;
      const state = load();
      for (const item of list) {
        const i = state.doc.items.findIndex((t) => t.id === item.id);
        if (i < 0) state.doc.items.push(item); else state.doc.items[i] = item;
        state.pending[item.id] = ++state.rev;
      }
      state.doc.updatedAt = now;
      save(state);
    },
    quoteOn: () => shared().quote !== false,
    startView: () => (START_VIEWS.includes(shared().startView) ? shared().startView : START_VIEWS[0]),
    setShared(patch, now = Date.now()) {
      const b = box('settings');
      b.doc = { ...b.doc, ...patch, updatedAt: Math.max(now, (b.doc.updatedAt || 0) + 1) };
      b.pending = true;
      saveBox('settings', b);
    },
    fileState: (id) => box('files').state[id],
    setFileState(id, value) {
      const b = box('files');
      if (value) b.state[id] = value; else delete b.state[id];
      saveBox('files', b);
    },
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
      for (const name of ['memos', 'settings', 'gcal', 'english', 'chinese']) saveBox(name, { ...box(name), sha: null, etag: null });
    },
  };
}
