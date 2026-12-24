// 아주 작은 IndexedDB 저장소 (보내기 전 사진용). 안 되는 환경이면 false/undefined 로 조용히 넘어감
type Data = Record<string, unknown>
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('v2-outbox', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('img'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error)
})
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try { return await new Promise<T>((res, rej) => { const t = db.transaction('img', mode), r = f(t.objectStore('img')); t.oncomplete = () => res(r.result); t.onerror = t.onabort = () => rej(t.error) }) }
  finally { db.close() }
}
export const idbSet = (id: string, data?: Data) => run('readwrite', s => s.put(data, id)).then(() => true, () => false)
export const idbGet = (id: string): Promise<Data | undefined> => run<Data | undefined>('readonly', s => s.get(id))
export const idbDel = (id: string) => run('readwrite', s => s.delete(id)).then(() => true, () => false)
