// 첨부 파일 본체는 localStorage에 담을 수 없어 IndexedDB에 둔다.
export function createBlobs(name = 'jejucj.todo.files') {
  let opening;
  const open = () => (opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = undefined; reject(req.error); };
  }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const req = fn(tx.objectStore('files'));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  };
  return {
    get: (id) => run('readonly', (s) => s.get(id)),
    put: (id, blob) => run('readwrite', (s) => s.put(blob, id)),
    delete: (id) => run('readwrite', (s) => s.delete(id)),
  };
}
