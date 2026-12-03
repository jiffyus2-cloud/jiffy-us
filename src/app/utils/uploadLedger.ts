/**
 * Registro de subidas: guardado «por tandas» que no se pierde.
 *
 * Por qué existe: un guardado sube TODAS las fotos y solo al final escribe el
 * pedido. Antes, las URLs de lo ya subido solo se anotaban si el guardado
 * entero terminaba bien; si se cortaba en la foto 80 de 120 (red móvil, el
 * vigilante de la cola, iOS cerrando la pestaña) el reintento volvía a subir
 * las 80. Aquí cada foto se anota EN CUANTO termina de subir:
 *
 * - En memoria, por `carpeta|blob:` → un reintento en la misma sesión sigue
 *   donde se quedó.
 * - En IndexedDB, por `carpeta|firma` (`nombre|tamaño|lastModified`, la misma
 *   firma de la copia local de photoStore) → aunque iOS recargue la página y
 *   las `blob:` cambien, las fotos recuperadas no se resuben.
 *
 * Siempre va por CARPETA del pedido (`orders/{uid}/{orderId}`): reutilizar un
 * archivo de la carpeta de otro pedido lo dejaría expuesto a la limpieza de
 * huérfanas / sueltas de ese otro pedido.
 *
 * Igual que photoStore, nada aquí lanza: sin IndexedDB o localStorage la app
 * funciona como antes (solo pierde la reanudación tras recargar).
 */

const DB_NAME = 'JiffyUploadLedger';
const DB_VERSION = 1;
const STORE = 'uploads';

/** Misma caducidad que la copia local de las fotos. */
export const UPLOAD_LEDGER_TTL_MS = 24 * 60 * 60 * 1000;

// ── Firma de cada blob: URL ─────────────────────────────────────────────────

const signatureByUrl = new Map<string, string>();

/** El organizador avisa de la firma de cada foto local que crea. */
export function registerPhotoSignature(blobUrl: string, signature: string | null | undefined): void {
  if (blobUrl && signature) signatureByUrl.set(blobUrl, signature);
}

export function signatureForUrl(blobUrl: string): string | undefined {
  return signatureByUrl.get(blobUrl);
}

// ── Registro en memoria ─────────────────────────────────────────────────────

const memory = new Map<string, string>();
const memKey = (folderPath: string, source: string) => `${folderPath}|${source}`;

// ── Registro en IndexedDB ───────────────────────────────────────────────────

interface LedgerRow { key: string; url: string; savedAt: number }

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function runTx<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => void, result: () => T, fallback: T): Promise<T> {
  return openDB().then(db => {
    if (!db) return fallback;
    return new Promise<T>(resolve => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(STORE, mode);
      } catch {
        db.close();
        resolve(fallback);
        return;
      }
      tx.oncomplete = () => { db.close(); resolve(result()); };
      tx.onerror = () => { db.close(); resolve(fallback); };
      tx.onabort = () => { db.close(); resolve(fallback); };
      try { work(tx.objectStore(STORE)); } catch { /* cae en onabort */ }
    });
  });
}

function readRow(key: string): Promise<LedgerRow | null> {
  let row: LedgerRow | null = null;
  return runTx('readonly', store => {
    const req = store.get(key);
    req.onsuccess = () => { row = (req.result as LedgerRow | undefined) ?? null; };
  }, () => row, null);
}

function writeRow(row: LedgerRow): Promise<boolean> {
  return runTx('readwrite', store => { store.put(row); }, () => true, false);
}

/** Borra lo caducado. Se llama al empezar cada guardado; es barato. */
export function purgeExpiredUploads(ttlMs = UPLOAD_LEDGER_TTL_MS): Promise<boolean> {
  const cutoff = Date.now() - ttlMs;
  return runTx('readwrite', store => {
    const req = store.getAll();
    req.onsuccess = () => {
      (req.result as LedgerRow[]).forEach(r => { if (!r || r.savedAt < cutoff) store.delete(r.key); });
    };
  }, () => true, false);
}

// ── API para el guardado ────────────────────────────────────────────────────

export interface LedgerOptions {
  /**
   * Comprueba que una URL recordada de una sesión ANTERIOR siga existiendo en
   * Storage (pudo borrarse). Lo de esta misma sesión no se comprueba: se acaba
   * de subir. Si falla o no se puede saber, se vuelve a subir: es lo seguro.
   */
  verify?: (url: string) => Promise<boolean>;
  ttlMs?: number;
}

/** URL de Storage ya subida para esta foto en esta carpeta, o `null`. */
export async function lookupUploaded(folderPath: string, source: string, opts: LedgerOptions = {}): Promise<string | null> {
  const hit = memory.get(memKey(folderPath, source));
  if (hit) return hit;

  const signature = signatureByUrl.get(source);
  if (!signature) return null;
  const row = await readRow(memKey(folderPath, signature));
  if (!row?.url) return null;
  if (row.savedAt < Date.now() - (opts.ttlMs ?? UPLOAD_LEDGER_TTL_MS)) return null;
  if (opts.verify) {
    let ok = false;
    try { ok = await opts.verify(row.url); } catch { ok = false; }
    if (!ok) return null;
  }
  memory.set(memKey(folderPath, source), row.url);
  return row.url;
}

/** Anota una foto recién subida. No espera a IndexedDB. */
export function recordUploaded(folderPath: string, source: string, url: string): void {
  memory.set(memKey(folderPath, source), url);
  const signature = signatureByUrl.get(source);
  if (signature) void writeRow({ key: memKey(folderPath, signature), url, savedAt: Date.now() });
}

// ── Id de pedido reservado ──────────────────────────────────────────────────
// El primer guardado de un álbum nuevo creaba el id del pedido en cada intento:
// si se cortaba, el reintento usaba OTRA carpeta y tenía que subirlo todo de
// nuevo. Se reserva un id hasta que el pedido exista de verdad.

const reservedKey = (uid: string) => `jiffy_reserved_order_id:${uid}`;

export function getReservedOrderId(uid: string): string | null {
  try { return localStorage.getItem(reservedKey(uid)); } catch { return null; }
}

export function setReservedOrderId(uid: string, orderId: string): void {
  try { localStorage.setItem(reservedKey(uid), orderId); } catch { /* sin almacenamiento: solo en memoria */ }
}

export function clearReservedOrderId(uid: string): void {
  try { localStorage.removeItem(reservedKey(uid)); } catch { /* nada */ }
}

/** Solo para pruebas. */
export function __resetUploadLedgerMemory(): void {
  memory.clear();
  signatureByUrl.clear();
}
