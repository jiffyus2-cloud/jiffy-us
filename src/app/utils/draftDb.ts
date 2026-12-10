/**
 * Almacén local de diseños sin terminar (IndexedDB `JiffyAppDB`).
 *
 * Lo estrenó el borrador de quien diseña sin sesión (`pending_checkout`) y aquí
 * viven también las sesiones de edición de utils/editSession. Estas funciones
 * SÍ rechazan si falla la base: cada llamante decide si eso importa.
 */
const DB_NAME = 'JiffyAppDB';
const STORE_NAME = 'drafts';

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction(STORE_NAME, mode);
        const req = work(tx.objectStore(STORE_NAME));
        tx.oncomplete = () => { db.close(); resolve(req.result as T); };
        tx.onerror = () => { db.close(); reject(tx.error); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      } catch (e) {
        db.close();
        reject(e);
      }
    };
  });
}

export const putDraft = (key: string, value: unknown) => run<unknown>('readwrite', s => s.put(value, key)).then(() => undefined);
export const getDraft = <T = any>(key: string) => run<T | undefined>('readonly', s => s.get(key));
export const deleteDraft = (key: string) => run<unknown>('readwrite', s => s.delete(key)).then(() => undefined);
