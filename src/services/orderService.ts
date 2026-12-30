import { db, storage } from '../lib/firebase';
import { collection, query, where, orderBy, getDocs, doc, getDoc, updateDoc, setDoc, deleteDoc, runTransaction, arrayUnion } from 'firebase/firestore';
import { ref, uploadString, getDownloadURL, uploadBytesResumable, getMetadata } from 'firebase/storage';
import { isDecodableImageBlob, quickStatusFromMetadata, type QuickPhotoStatus } from '../app/utils/photoHealth';
import { SaveCancelledError } from '../app/utils/saveQueue';
import { stageChange, type OrderStage } from '../app/utils/orderStage';

/**
 * Versión del esquema del documento `orders/{id}`.
 * v2 añade `photoCount`, que permite detectar por query cualquier discrepancia entre
 * el número de fotos que el editor creía tener y las que realmente quedaron guardadas.
 * v3 añade `createdSchemaVersion`: la versión con la que se CREÓ el pedido. Solo se
 * escribe al crear, nunca al actualizar, así un borrador del sistema anterior conserva
 * la marca aunque se vuelva a guardar con código nuevo (ver `isLegacyOrder`).
 */
export const SCHEMA_VERSION = 3;

/**
 * Pedidos creados antes de v3 (2026-09-18): no llevan `createdSchemaVersion`. El panel
 * los etiqueta como "sistema anterior" para poder separar, al investigar borradores
 * duplicados o fallos, los que nacieron con el código viejo de los nuevos.
 */
export function isLegacyOrder(order: any): boolean {
  return !(typeof order?.createdSchemaVersion === 'number' && order.createdSchemaVersion >= 3);
}

export const sanitizeForFirestore = (obj: any): any => {
  if (obj === undefined) return null;
  if (obj === null || typeof obj !== 'object' || obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map(item => sanitizeForFirestore(item));

  return Object.entries(obj).reduce((acc, [key, value]) => {
    if (value !== undefined) {
      acc[key] = sanitizeForFirestore(value);
    }
    return acc;
  }, {} as any);
};

const isBase64 = (str: string | undefined | null) => {
  if (!str) return false;
  if (typeof str !== 'string') return false;
  if (str.startsWith('data:image')) return true;
  return false;
};

const isBlobUrl = (str: string | undefined | null) => {
  if (!str) return false;
  if (typeof str !== 'string') return false;
  return str.startsWith('blob:');
};

/** Una URL local (`blob:` o `data:`) solo vive en esta pestaña: nunca debe llegar a Firestore. */
const isLocalUrl = (str: any): str is string => isBase64(str) || isBlobUrl(str);

// ─────────────────────────────────────────────────────────────────────────────
// Errores tipados
// ─────────────────────────────────────────────────────────────────────────────

export interface UploadFailure {
  /** Índice de página, o -1 si el fallo es de la portada. */
  pageIndex: number;
  /** Índice de slot dentro de la página, o -1 para portada. */
  slotIndex: number;
  /** URL local original, para poder señalarla en el editor. */
  sourceUrl: string;
  /**
   * `unreadable`: el archivo está vacío, dañado o en un formato que el navegador
   * no lee; reintentar no sirve, hay que reemplazar la foto. `upload` (o sin
   * valor): falló la subida (conexión).
   */
  reason?: 'upload' | 'unreadable';
}

/** La foto local no es una imagen legible: subirla dejaría un hueco en el álbum. */
export class UnreadableImageError extends Error {
  constructor() {
    super('La foto está vacía, dañada o en un formato que no se puede leer');
    this.name = 'UnreadableImageError';
  }
}

/**
 * Se lanza cuando alguna imagen no se pudo subir tras todos los reintentos.
 * El guardado se aborta ENTERO: es preferible dejar intacto el último documento
 * válido a persistir un documento con huecos donde antes había fotos.
 */
export class PhotoUploadError extends Error {
  constructor(public failures: UploadFailure[]) {
    super(`No se pudieron subir ${failures.length} foto(s)`);
    this.name = 'PhotoUploadError';
  }
}

/**
 * Se lanza cuando el guardado reduciría de forma sospechosa el número de fotos
 * del pedido. El llamante decide si confirmar con el usuario y reintentar con
 * `allowShrink`.
 */
export class PhotoLossError extends Error {
  constructor(public before: number, public after: number) {
    super(`El guardado reduciría las fotos de ${before} a ${after}`);
    this.name = 'PhotoLossError';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Utilidades de conteo y validación (puras: testeadas en orderService.test.ts)
// ─────────────────────────────────────────────────────────────────────────────

/** Fotos reales (no huecos) en la estructura `pages` de un álbum. */
export function countAlbumPhotos(pages: any[] | undefined | null): number {
  return (pages || []).reduce(
    (n: number, p: any) => n + (Array.isArray(p?.images) ? p.images.filter(Boolean).length : 0),
    0
  );
}

/** Fotos de un documento/payload, sea álbum o calendario. */
export function countPersistedPhotos(data: any): number {
  const fromPages = countAlbumPhotos(data?.pages);
  if (fromPages > 0) return fromPages;

  return (data?.photos || []).filter(Boolean).length;
}

/**
 * Fotos que el cliente conserva en el diseño: las colocadas y las que esperan en
 * el cajón del lienzo en blanco. Es lo que mira la guarda anti-pérdida: devolver
 * una foto de la página al cajón no es perderla.
 */
export function countKeptPhotos(data: any): number {
  return countPersistedPhotos(data) + (Array.isArray(data?.photoDrawer) ? data.photoDrawer.filter(Boolean).length : 0);
}

/**
 * Última línea de defensa antes de escribir en Firestore. Una `blob:` persistida
 * es basura irrecuperable (muere con la pestaña), así que preferimos fallar ruidosamente.
 */
export function assertNoLocalUrls(payload: any): void {
  const bad: string[] = [];
  JSON.stringify(payload, (_key, value) => {
    if (isLocalUrl(value)) bad.push(String(value).slice(0, 40));
    return value;
  });
  if (bad.length > 0) {
    throw new Error(
      `Intento de persistir ${bad.length} URL(s) locales en Firestore: ${bad.slice(0, 3).join(', ')}`
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Subida de imágenes
// ─────────────────────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Sube un blob informando del avance POR BYTES. Con `uploadBytes` (de un solo
 * golpe) no había ninguna señal hasta terminar cada foto: una original de iPhone
 * por datos móviles tarda minutos, la barra se quedaba en 0 % («congelado») y el
 * vigilante de la cola podía abandonar como "colgada" una subida que sí avanzaba.
 * Si `signal` se aborta, la subida se cancela de verdad (antes seguía gastando
 * red en segundo plano y competía con el reintento del usuario).
 */
function uploadBlobWithProgress(
  storageRef: ReturnType<typeof ref>,
  blob: Blob,
  onFraction?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new SaveCancelledError()); return; }
    const task = uploadBytesResumable(storageRef, blob);
    const onAbort = () => task.cancel();
    signal?.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    task.on(
      'state_changed',
      snap => {
        if (snap.totalBytes > 0) onFraction?.(snap.bytesTransferred / snap.totalBytes);
      },
      error => {
        cleanup();
        reject(signal?.aborted ? new SaveCancelledError() : error);
      },
      () => {
        cleanup();
        getDownloadURL(task.snapshot.ref).then(resolve, reject);
      },
    );
  });
}

async function uploadImage(
  path: string,
  imageData: string,
  onFraction?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  const storageRef = ref(storage, path);

  // Antes de subir, comprobar que es una imagen legible: si no, se guardaba igual
  // y el pedido quedaba con "No se cargó" y huecos en el PDF sin avisar a nadie.
  if (!isLocalUrl(imageData)) return imageData;

  const localBlob = await (await fetch(imageData)).blob();
  if (!(await isDecodableImageBlob(localBlob))) throw new UnreadableImageError();

  if (isBase64(imageData)) {
    const result = await uploadString(storageRef, imageData, 'data_url');
    return await getDownloadURL(result.ref);
  } else if (isBlobUrl(imageData)) {
    return await uploadBlobWithProgress(storageRef, localBlob, onFraction, signal);
  }

  return imageData;
}

/** Subida con reintentos y backoff exponencial + jitter (0.5 s, 1 s). */
async function uploadImageWithRetry(
  path: string,
  imageData: string,
  attempts = 3,
  onFraction?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await uploadImage(path, imageData, onFraction, signal);
    } catch (error) {
      // Una foto ilegible no mejora reintentando, y un guardado abandonado tampoco.
      if (error instanceof UnreadableImageError || error instanceof SaveCancelledError) throw error;
      if (signal?.aborted) throw new SaveCancelledError();
      lastError = error;
      console.warn(`[upload] intento ${i + 1}/${attempts} falló para ${path}`, error);
      if (i < attempts - 1) await sleep(500 * 2 ** i + Math.random() * 250);
    }
  }
  throw lastError;
}

export interface UploadContext {
  folderPath: string;
  /** blob:/data: → URL de Storage ya conocida de un guardado anterior de esta sesión. */
  knownUrls: Record<string, string>;
  /** Nuevas equivalencias descubiertas en este guardado; se devuelven al llamante. */
  newUrls: Record<string, string>;
  failures: UploadFailure[];
  tick: () => void;
  /** Avance (0–1) de la foto que se está subiendo ahora mismo. */
  partial?: (fraction: number) => void;
  /** Guardado abandonado por el vigilante: no empezar ni continuar subidas. */
  signal?: AbortSignal;
  hooks?: UploadHooks;
  /** Subidas en curso por foto local: la misma foto en dos huecos no se sube dos veces a la vez. */
  inFlight?: Map<string, Promise<string | null>>;
  /** Avance (0–1) de cada subida simultánea; `partial` recibe la suma. */
  fractions?: Map<object, number>;
  /** Álbumes: páginas terminadas seguidas desde la primera, y total de páginas. */
  pages?: (pagesDone: number, pagesTotal: number) => void;
}

/**
 * Registro de subidas por tandas (ver app/utils/uploadLedger): cada foto se
 * anota en cuanto sube, y un guardado posterior a la MISMA carpeta la reutiliza
 * en vez de subirla otra vez. Así un guardado cortado no empieza de cero.
 */
export interface UploadHooks {
  lookup?: (folderPath: string, source: string) => Promise<string | null> | string | null;
  onUploaded?: (folderPath: string, source: string, url: string) => void;
}

/** Avance detallado: fotos resueltas de las que había que subir. */
export interface UploadCount {
  done: number;
  total: number;
  /** Álbumes: páginas terminadas seguidas desde la primera («hasta aquí ya está»). */
  pagesDone?: number;
  pagesTotal?: number;
}

/**
 * Devuelve la URL remota de una imagen, subiéndola si hace falta.
 * Devuelve `null` SOLO si la subida falló definitivamente; en ese caso el fallo queda
 * registrado en `ctx.failures` y el guardado se abortará antes de escribir nada.
 */
async function resolvePhotoUrl(
  source: string | null | undefined,
  ctx: UploadContext,
  buildPath: () => string,
  pageIndex: number,
  slotIndex: number
): Promise<string | null> {
  if (!source) return null;
  // Ya es una URL de Storage: idempotente, no se resube.
  if (!isLocalUrl(source)) return source;

  const cached = ctx.knownUrls[source] || ctx.newUrls[source];
  if (cached) {
    ctx.tick();
    return cached;
  }

  // La misma foto se está subiendo ahora en otro hueco: esperar a esa subida.
  // Si falló, se intenta de nuevo aquí (igual que cuando se subían de una en una).
  const running = ctx.inFlight?.get(source);
  if (running) {
    const url = await running;
    if (url) {
      ctx.tick();
      return url;
    }
  }

  if (!ctx.inFlight) return resolveAndUpload(source, ctx, buildPath, pageIndex, slotIndex);
  const attempt = resolveAndUpload(source, ctx, buildPath, pageIndex, slotIndex);
  const settled = attempt.catch(() => null);
  ctx.inFlight.set(source, settled);
  try {
    return await attempt;
  } finally {
    if (ctx.inFlight.get(source) === settled) ctx.inFlight.delete(source);
  }
}

async function resolveAndUpload(
  source: string,
  ctx: UploadContext,
  buildPath: () => string,
  pageIndex: number,
  slotIndex: number
): Promise<string | null> {
  if (ctx.signal?.aborted) throw new SaveCancelledError();

  // Ya subida en un intento anterior que se cortó: se reutiliza. La portada no
  // entra: su ruta es fija (cover_image) y cada subida nueva invalida la URL anterior.
  const useLedger = pageIndex >= 0;
  if (useLedger && ctx.hooks?.lookup) {
    let prior: string | null = null;
    try { prior = await ctx.hooks.lookup(ctx.folderPath, source); } catch { prior = null; }
    if (prior) {
      ctx.newUrls[source] = prior;
      ctx.tick();
      return prior;
    }
  }

  // Con varias subidas a la vez, la barra recibe la suma de lo que lleva cada una.
  const token = {};
  const onFraction = ctx.partial
    ? (fraction: number) => {
        if (!ctx.fractions) { ctx.partial!(fraction); return; }
        ctx.fractions.set(token, fraction);
        let sum = 0;
        ctx.fractions.forEach(f => { sum += f; });
        ctx.partial!(sum);
      }
    : undefined;

  try {
    const url = await uploadImageWithRetry(buildPath(), source, 3, onFraction, ctx.signal);
    ctx.newUrls[source] = url;
    if (useLedger) try { ctx.hooks?.onUploaded?.(ctx.folderPath, source, url); } catch { /* el registro nunca rompe el guardado */ }
    return url;
  } catch (error) {
    // Abandonado: no es una foto fallida, el guardado entero se descarta.
    if (error instanceof SaveCancelledError) throw error;
    ctx.failures.push({
      pageIndex, slotIndex, sourceUrl: source,
      reason: error instanceof UnreadableImageError ? 'unreadable' : 'upload',
    });
    return null;
  } finally {
    // Primero se quita su avance parcial y luego cuenta como terminada: si no, la
    // barra contaría esta foto dos veces durante un instante.
    ctx.fractions?.delete(token);
    ctx.tick();
  }
}

/**
 * Cuántas fotos se suben a la vez. De una en una, 700 fotos tardaban media hora
 * o más (cada una espera su ida y vuelta a Storage). En iPhone se queda en 2:
 * cada subida decodifica la foto para comprobarla, y Safari descarta la pestaña
 * si se le pide demasiada memoria de golpe.
 */
export function uploadConcurrency(): number {
  if (typeof navigator === 'undefined') return 3;
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
  return isIOS ? 2 : 3;
}

/**
 * Ejecuta `work` sobre cada elemento con como mucho `limit` a la vez. Si uno
 * lanza (guardado abandonado), no se empiezan más, se espera a que terminen los
 * que ya estaban en marcha y se relanza el primer error.
 */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  let firstError: unknown;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      const item = items[next++];
      try {
        await work(item);
      } catch (e) {
        if (!failed) { failed = true; firstError = e; }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  if (failed) throw firstError;
}

const photoPath = (ctx: UploadContext, i: number, j: number) =>
  `${ctx.folderPath}/photos/${i}_${j}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/**
 * Construye `pages` para un álbum. Antes esta lógica estaba duplicada literalmente
 * en `createDraftOrder` y `updateOrderDesign`, y la copia de cada una tenía su propio
 * `catch { photoUrl = null }` silencioso.
 */
export async function buildAlbumPages(designData: any, ctx: UploadContext): Promise<any[]> {
  const {
    photos = [],
    pageLayouts = {},
    pageLayoutVariants = {},
    textBoxSlots = {},
    photoCrops = {},
  } = designData;

  const pages: any[] = [];

  // Primero se arma la lista de huecos (en orden) y luego se suben varios a la
  // vez; cada resultado vuelve a SU hueco, así que el orden no cambia.
  const results: (string | null)[][] = [];
  const jobs: { i: number; j: number; source: string | null }[] = [];
  for (let i = 0; i < photos.length; i++) {
    // Aseguramos que sea un array para evitar el error de .forEach is not a function
    const pagePhotos = Array.isArray(photos[i]) ? photos[i] : [photos[i]];
    const variantSlotCount = (pageLayoutVariants[i] as number) || pagePhotos.length;
    const totalSlots = Math.max(pagePhotos.length, variantSlotCount);
    results.push(new Array(totalSlots).fill(null));
    for (let j = 0; j < totalSlots; j++) {
      jobs.push({ i, j, source: (j < pagePhotos.length ? pagePhotos[j] : null) || null });
    }
  }

  // Indicador «página X de Y»: X es la última página que tiene listas todas sus
  // fotos Y todas las anteriores, así que el número solo avanza.
  const remaining = results.map(r => r.length);
  let pagesDone = 0;
  const advancePages = () => {
    const before = pagesDone;
    while (pagesDone < remaining.length && remaining[pagesDone] === 0) pagesDone++;
    if (pagesDone !== before) ctx.pages?.(pagesDone, remaining.length);
  };
  ctx.pages?.(0, remaining.length);
  advancePages();

  ctx.inFlight ??= new Map();
  ctx.fractions ??= new Map();
  await runWithConcurrency(jobs, uploadConcurrency(), async ({ i, j, source }) => {
    results[i][j] = await resolvePhotoUrl(source, ctx, () => photoPath(ctx, i, j), i, j);
    remaining[i]--;
    advancePages();
  });
  // Terminan en cualquier orden: se listan por página y hueco para el aviso.
  ctx.failures.sort((a, b) => a.pageIndex - b.pageIndex || a.slotIndex - b.slotIndex);

  for (let i = 0; i < photos.length; i++) {
    const uploadedPhotos = results[i];
    const pageCrops: any = {};
    uploadedPhotos.forEach((photoUrl, j) => {
      if (photoUrl) pageCrops[j] = photoCrops[`${i}-${j}`] || { x: 50, y: 50, zoom: 1 };
    });

    pages.push({
      pageIndex: i,
      images: uploadedPhotos,
      layout: pageLayouts[i] || 1,
      variant: pageLayoutVariants[i] || null,
      texts: textBoxSlots[i] || {},
      crops: pageCrops,
    });
  }

  return pages;
}

/**
 * Ruta ÚNICA por subida. Antes era `loose_photos/photo${i}` (fija por slot): al subir
 * otra foto al mismo índice se sobrescribía el objeto en Storage y el token de
 * descarga de la URL anterior dejaba de valer, así que fotos ya guardadas del
 * calendario devolvían 403 y el editor mostraba "No se cargó".
 */
const loosePhotoPath = (folderPath: string, i: number) =>
  `${folderPath}/loose_photos/photo${i}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/**
 * Fotos sueltas (calendario): una por slot/mes. Los huecos se conservan como `''`
 * (solo se recortan los del final) para que el índice siga siendo el mes: si se
 * compactaban, al reabrir el borrador las fotos se corrían de mes y los recortes,
 * indexados por slot, quedaban aplicados a la foto equivocada.
 */
export async function buildLoosePhotos(photos: any[], ctx: UploadContext): Promise<string[]> {
  const finalPhotos: string[] = [];
  for (let i = 0; i < photos.length; i++) {
    const source = Array.isArray(photos[i]) ? photos[i][0] : photos[i];
    const url = await resolvePhotoUrl(
      source, ctx, () => loosePhotoPath(ctx.folderPath, i), i, 0
    );
    finalPhotos.push(url || '');
  }
  while (finalPhotos.length > 0 && !finalPhotos[finalPhotos.length - 1]) finalPhotos.pop();
  return finalPhotos;
}

/**
 * Sube las fotos del cajón (lienzo en blanco): todavía no están en ninguna
 * página, pero tienen que seguir ahí al abrir el borrador en otro dispositivo.
 * Para los avisos cuentan como una página más después de la última.
 */
export async function buildPhotoDrawer(drawer: string[], pageCount: number, ctx: UploadContext): Promise<string[]> {
  const urls: (string | null)[] = new Array(drawer.length).fill(null);
  ctx.inFlight ??= new Map();
  ctx.fractions ??= new Map();
  await runWithConcurrency(drawer.map((source, j) => ({ source, j })), uploadConcurrency(), async ({ source, j }) => {
    urls[j] = await resolvePhotoUrl(source, ctx, () => photoPath(ctx, pageCount, j), pageCount, j);
  });
  return urls.filter((url): url is string => !!url);
}

/** Cuenta cuántas imágenes locales hay que resolver, para la barra de progreso. */
function countPendingUploads(designData: any): number {
  let total = 0;
  if (isLocalUrl(designData?.coverData?.image)) total++;

  (designData?.photos || []).forEach((item: any) => {
    if (Array.isArray(item)) item.forEach((url: any) => { if (isLocalUrl(url)) total++; });
    else if (isLocalUrl(item)) total++;
  });
  (designData?.photoDrawer || []).forEach((url: any) => { if (isLocalUrl(url)) total++; });

  return total;
}

interface ProcessedAssets {
  coverData: any;
  finalPages: any[];
  finalPhotos: string[];
  /** Cajón del lienzo en blanco; `null` si el álbum no se armó en ese modo. */
  finalDrawer: string[] | null;
  newUrls: Record<string, string>;
  failures: UploadFailure[];
}

/** Sube todas las imágenes del diseño y devuelve la estructura lista para Firestore. */
async function processDesignAssets(
  designData: any,
  productString: string,
  folderPath: string,
  knownUrls: Record<string, string>,
  onProgress?: (progress: number, count?: UploadCount) => void,
  signal?: AbortSignal,
  hooks?: UploadHooks
): Promise<ProcessedAssets> {
  const totalUploads = countPendingUploads(designData);
  let completedUploads = 0;
  let pagesDone = 0;
  let pagesTotal = 0;

  const report = (fraction: number) => {
    if (onProgress && totalUploads > 0) {
      onProgress(
        Math.min(95, Math.round(((completedUploads + fraction) / totalUploads) * 95)),
        {
          done: Math.min(completedUploads, totalUploads),
          total: totalUploads,
          ...(pagesTotal > 0 ? { pagesDone, pagesTotal } : {}),
        },
      );
    }
  };
  /** Suma del avance de las subidas en curso (para no hacer retroceder la barra). */
  const inProgress = () => {
    let sum = 0;
    ctx.fractions?.forEach(f => { sum += f; });
    return sum;
  };

  const ctx: UploadContext = {
    folderPath,
    knownUrls,
    newUrls: {},
    failures: [],
    signal,
    hooks,
    tick: () => {
      completedUploads++;
      // Las otras subidas en curso siguen contando: la barra no debe retroceder.
      report(inProgress());
    },
    pages: (done, total) => {
      pagesDone = done;
      pagesTotal = total;
      report(inProgress());
    },
    // Cada trozo subido también cuenta como avance (y mantiene vivo al vigilante
    // mientras de verdad lleguen bytes; una red parada sigue cayendo por tiempo).
    // Con subidas simultáneas llega la SUMA de lo que lleva cada una (puede pasar de 1).
    partial: (fraction) => report(Math.max(0, fraction)),
  };

  if (totalUploads === 0 && onProgress) onProgress(50);

  const coverData = { ...designData.coverData };
  if (coverData.image) {
    const resolved = await resolvePhotoUrl(
      coverData.image, ctx, () => `${folderPath}/cover_image`, -1, -1
    );
    // Si falló, `ctx.failures` ya lo registró y el guardado se abortará más abajo.
    coverData.image = resolved ?? '';
  }

  let finalPages: any[] = [];
  let finalPhotos: string[] = [];
  let finalDrawer: string[] | null = null;

  if (productString.includes('album') || productString.includes('photobook')) {
    finalPages = await buildAlbumPages(designData, ctx);
    if (Array.isArray(designData.photoDrawer)) {
      finalDrawer = await buildPhotoDrawer(designData.photoDrawer, finalPages.length, ctx);
    }
  } else if (
    productString.includes('calendar') ||
    productString.includes('calendario')
  ) {
    finalPhotos = await buildLoosePhotos(designData.photos || [], ctx);
  }

  return { coverData, finalPages, finalPhotos, finalDrawer, newUrls: ctx.newUrls, failures: ctx.failures };
}

/**
 * Lista plana de fotos, duplicada en el campo raíz `photos` por compatibilidad
 * (la leen OrderDetailsModal y los exportes de OwnerDashboard).
 * Nunca puede contener URLs locales.
 */
function buildFlatPhotoList(assets: ProcessedAssets, designData: any): string[] {
  if (assets.finalPhotos.length > 0) return assets.finalPhotos;
  if (assets.finalPages.length > 0) {
    return assets.finalPages.flatMap((p: any) => (p.images || []).filter(Boolean));
  }
  const raw = (designData.photos || []).flat(Infinity).filter(Boolean);
  const remote = raw.filter((url: any) => !isLocalUrl(url));
  if (remote.length !== raw.length) {
    console.error(
      `[orderService] Se descartaron ${raw.length - remote.length} URL(s) locales del campo raíz photos ` +
      `(productType sin rama de subida propia).`
    );
  }
  return remote;
}

export interface SaveResult {
  orderId: string;
  /** Equivalencias blob:/data: → URL de Storage, para que el editor no resuba lo ya subido. */
  uploadedUrlMap: Record<string, string>;
}

/**
 * Cadena que decide la rama de subida (álbum / calendario). Manda `productType`
 * ('album' | 'calendar'): `product.type` del calendario es su formato
 * ('wall-notes', 'desk'…) y no contiene "calendar", así que con él las fotos del
 * calendario no se subían y el pedido llegaba al checkout sin ninguna.
 */
export function resolveProductString(product: any, productType?: string): string {
  return String(productType || product?.type || product?.id || product?.name || '').toLowerCase();
}

/**
 * ¿Sigue existiendo en Storage el archivo de esta URL de descarga? Pide solo los
 * metadatos (no descarga la foto). Ante cualquier duda devuelve `false`, y el
 * llamante vuelve a subirla.
 */
export async function storageUrlExists(url: string): Promise<boolean> {
  try {
    await getMetadata(ref(storage, url));
    return true;
  } catch {
    return false;
  }
}

/**
 * Comprobación rápida de una foto ya guardada, para el guardado final: pide solo
 * los metadatos (milisegundos) en vez de descargar y decodificar la foto entera
 * (antes, terminar un álbum de 300 fotos descargaba más de 1 GB). Archivo que no
 * existe o vacío → 'broken'; formato que el navegador no muestra seguro (HEIC…),
 * URL que no es de Storage o cualquier otro error → 'unknown' (se carga de verdad).
 */
export async function storagePhotoQuickStatus(url: string): Promise<QuickPhotoStatus> {
  if (!/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com)\//.test(url) && !url.startsWith('gs://')) {
    return 'unknown';
  }
  try {
    const meta = await getMetadata(ref(storage, url));
    return quickStatusFromMetadata(meta);
  } catch (e: any) {
    return e?.code === 'storage/object-not-found' ? 'broken' : 'unknown';
  }
}

/** Id nuevo para un pedido, sin escribir nada (se reserva antes del primer guardado). */
export function newOrderId(): string {
  return doc(collection(db, 'orders')).id;
}

/**
 * ¿Está libre el id reservado? Las reglas niegan leer un pedido que no existe
 * (o que es de otra persona) con permission-denied: eso es «libre». Si existe y
 * es nuestro, NO está libre (crearlo pisaría otro álbum). Cualquier otro error
 * (sin red) se propaga: mejor fallar y reintentar que arriesgarse a pisarlo.
 */
async function isOrderIdFree(orderId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'orders', orderId));
    return !snap.exists();
  } catch (e: any) {
    if (e?.code === 'permission-denied') return true;
    throw e;
  }
}

export async function createDraftOrder(
  userId: string,
  designData: any,
  product: any,
  onProgress?: (progress: number, count?: UploadCount) => void,
  existingOrderId?: string,
  productType?: string,
  status: 'draft' | 'saved_draft' = 'draft',
  userInfo?: { name?: string; email?: string },
  allowShrink = false,
  signal?: AbortSignal,
  extra?: {
    /** Id reservado para el pedido NUEVO: los reintentos suben a la misma carpeta. */
    reservedOrderId?: string;
    hooks?: UploadHooks;
  }
): Promise<SaveResult> {
  let newId: string | undefined;
  if (!existingOrderId && extra?.reservedOrderId) {
    newId = (await isOrderIdFree(extra.reservedOrderId)) ? extra.reservedOrderId : undefined;
  }
  const orderRef = existingOrderId
    ? doc(db, 'orders', existingOrderId)
    : newId ? doc(db, 'orders', newId) : doc(collection(db, 'orders'));
  const orderId = existingOrderId || orderRef.id;
  const folderPath = `orders/${userId}/${orderId}`;

  const productString = resolveProductString(product, productType);

  // Leemos el documento existente ANTES de subir nada: lo necesitamos para la guarda
  // anti-pérdida y para saber si toca crear o actualizar.
  const existingSnap = existingOrderId ? await getDoc(orderRef) : null;
  const existing = existingSnap?.exists() ? existingSnap.data() : null;

  const assets = await processDesignAssets(
    designData, productString, folderPath, designData.uploadedUrlMap || {}, onProgress, signal, extra?.hooks
  );

  // ── Nunca persistir un hueco donde el usuario tiene una foto ────────────────
  if (assets.failures.length > 0) {
    throw new PhotoUploadError(assets.failures);
  }

  let cleanCustomization = { ...designData.customization };
  if (cleanCustomization.coverContent && cleanCustomization.coverContent.coverImage) {
    cleanCustomization = {
      ...cleanCustomization,
      coverContent: {
        ...cleanCustomization.coverContent,
        coverImage: 'uploaded',
      },
    };
  }

  const safePhotosToSave = buildFlatPhotoList(assets, designData);
  const now = new Date().toISOString();

  const designFields = {
    product,
    productType: productType || productString,
    customization: cleanCustomization,
    coverData: assets.coverData,
    photoCrops: designData.photoCrops || {},
    textBoxSlots: designData.textBoxSlots || {},
    pageLayouts: designData.pageLayouts || {},
    pageLayoutVariants: designData.pageLayoutVariants || {},
    pages: assets.finalPages,
    photos: safePhotosToSave,
    // Solo en álbumes de lienzo en blanco (o para quitar un cajón que ya no aplica).
    ...(assets.finalDrawer || existing?.photoDrawer ? { photoDrawer: assets.finalDrawer } : {}),
    schemaVersion: SCHEMA_VERSION,
    photoCount: 0, // se rellena justo debajo
    updatedAt: now,
  };
  designFields.photoCount = countPersistedPhotos(designFields);

  // ── Guarda anti-pérdida ────────────────────────────────────────────────────
  if (existing) {
    const before = countKeptPhotos(existing);
    const after = countKeptPhotos(designFields);
    if (before > 0) {
      // Vaciar por completo un pedido con fotos nunca es intencional.
      if (after === 0) throw new PhotoLossError(before, 0);
      if (!allowShrink && before >= 10 && after < before * 0.5) {
        throw new PhotoLossError(before, after);
      }
    }
  }

  if (existing) {
    // `updateDoc` reemplaza por completo cada campo que nombramos y deja intactos
    // los que no nombramos: así no pisamos createdAt, total, shippingAddress ni
    // billingAddress, y a la vez los mapas de crops/layouts se reemplazan de verdad
    // (con setDoc({merge:true}) las claves borradas sobrevivirían).
    const updatePayload: any = { ...designFields };

    // El estado solo puede retroceder a borrador si el pedido aún no avanzó.
    if (!existing.status || ['draft', 'saved_draft'].includes(existing.status)) {
      updatePayload.status = status;
    }
    if (userInfo?.name) updatePayload.customerName = userInfo.name;
    if (userInfo?.email) updatePayload.customerEmail = userInfo.email;

    const finalPayload = sanitizeForFirestore(JSON.parse(JSON.stringify(updatePayload)));
    assertNoLocalUrls(finalPayload);
    // Un guardado abandonado por inactividad no debe escribir: el siguiente ya
    // lleva datos más nuevos y este los pisaría al despertar.
    if (signal?.aborted) throw new SaveCancelledError();
    await updateDoc(orderRef, finalPayload);
  } else {
    const createPayload = {
      id: orderId,
      userId,
      customerName: userInfo?.name || null,
      customerEmail: userInfo?.email || null,
      status,
      total: 0,
      createdAt: now,
      createdSchemaVersion: SCHEMA_VERSION,
      ...designFields,
    };
    const finalPayload = sanitizeForFirestore(JSON.parse(JSON.stringify(createPayload)));
    assertNoLocalUrls(finalPayload);
    if (signal?.aborted) throw new SaveCancelledError();
    await setDoc(orderRef, finalPayload);
  }

  if (onProgress) onProgress(100);

  return { orderId, uploadedUrlMap: assets.newUrls };
}

export const CUSTOM_ALBUM_PRODUCT_TYPE = 'custom-album';
export const CUSTOM_ALBUM_STATUS = 'custom_pendiente';

export async function createCustomAlbumOrder(
  userId: string,
  size: 'customAlbum20x20' | 'customAlbum30x30' | 'customAlbumRect',
  userInfo?: { name?: string; email?: string }
): Promise<string> {
  const orderRef = doc(collection(db, 'orders'));
  const orderId = orderRef.id;
  const payload = {
    id: orderId,
    userId,
    customerName: userInfo?.name || null,
    customerEmail: userInfo?.email || null,
    status: CUSTOM_ALBUM_STATUS,
    productType: CUSTOM_ALBUM_PRODUCT_TYPE,
    product: { id: 'custom-album', name: 'Álbum Personalizado', type: CUSTOM_ALBUM_PRODUCT_TYPE },
    customAlbumSize: size,
    total: 0,
    schemaVersion: SCHEMA_VERSION,
    createdSchemaVersion: SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await setDoc(orderRef, sanitizeForFirestore(payload));
  return orderId;
}

export async function getOrder(orderId: string) {
  const docRef = doc(db, 'orders', orderId);
  const docSnap = await getDoc(docRef);
  if (docSnap.exists()) {
    return { id: docSnap.id, ...docSnap.data() };
  }
  return null;
}

export async function updateOrderAddresses(
  orderId: string,
  addresses: { shippingAddress: any, billingAddress: any },
  total: number,
  status: string = 'pending_payment',
  /**
   * Campos extra del pedido. Hoy lo usa el código de descuento: el webhook del
   * backend lee `discountCode` del pedido para contar el canje cuando el pago se
   * confirma, así que tiene que quedar guardado antes de ir a Stripe.
   */
  extra: Record<string, any> = {}
) {
  const docRef = doc(db, 'orders', orderId);
  await updateDoc(docRef, {
    ...addresses,
    ...extra,
    total,
    status,
    updatedAt: new Date().toISOString()
  });
}

export async function getUserOrders(userId: string) {
  const ordersRef = collection(db, 'orders');
  const q = query(
    ordersRef,
    where('userId', '==', userId),
    orderBy('createdAt', 'desc')
  );

  const querySnapshot = await getDocs(q);
  const orders: any[] = [];
  querySnapshot.forEach((doc) => {
    orders.push({ id: doc.id, ...doc.data() });
  });

  return orders;
}

/**
 * Estados en los que el dueño de la tienda puede abrir el pedido de un cliente en
 * el editor para asistirlo (modo asistencia). Son justo los que el panel agrupa
 * como "Pendientes de Pago / Borradores": el diseño sigue siendo del cliente y
 * todavía no entró en producción.
 */
export const ASSISTABLE_DRAFT_STATUSES: readonly string[] = ['draft', 'saved_draft', 'pending_payment'];

/**
 * Pedidos ya pagados que todavía se pueden editar (columna "Pagado" del panel).
 * Se edita el diseño, nunca el número de páginas: es lo que se cobró.
 */
export const PAID_EDITABLE_STATUSES: readonly string[] = ['paid', 'mock_paid'];

/** Un guardado sobre un pedido pagado cambiaría su número de páginas. */
export class PageCountChangedError extends Error {
  constructor(public before: number, public after: number) {
    super(`El pedido pagado tiene ${before} páginas y el guardado dejaría ${after}`);
    this.name = 'PageCountChangedError';
  }
}

export async function getUserSavedDrafts(userId: string) {
  const ordersRef = collection(db, 'orders');
  const q = query(
    ordersRef,
    where('userId', '==', userId),
    where('status', '==', 'saved_draft'),
    orderBy('updatedAt', 'desc')
  );
  const querySnapshot = await getDocs(q);
  const drafts: any[] = [];
  querySnapshot.forEach((doc) => {
    drafts.push({ id: doc.id, ...doc.data() });
  });
  return drafts;
}

export async function deleteSavedDraft(draftId: string): Promise<void> {
  const docRef = doc(db, 'orders', draftId);
  await deleteDoc(docRef);
}

/**
 * `previousStatus` es el estado del que sale el pedido: al entrar a producción se
 * recuerda en `paidStatus` si era `paid` o `mock_paid` (cerrado sin cobro), para
 * que `returnOrderToPaid` lo devuelva tal como estaba.
 */
export async function updateOrderStatus(orderId: string, status: string, previousStatus?: string): Promise<void> {
  const docRef = doc(db, 'orders', orderId);
  const now = new Date().toISOString();
  // `deliveredAt` decide cuándo el pedido pasa a «Archivados» en el panel; no se
  // puede confiar en `updatedAt`, que cambia con cualquier edición posterior.
  await updateDoc(docRef, {
    status,
    updatedAt: now,
    ...(status === 'entregado' ? { deliveredAt: now } : {}),
    ...(status === 'en_produccion' && previousStatus && PAID_EDITABLE_STATUSES.includes(previousStatus)
      ? { paidStatus: previousStatus } : {}),
  });
}

/** El pedido cambió de estado mientras se revisaba (otra pestaña, el tablero…). */
export class OrderStageChangedError extends Error {
  constructor(public status: string) {
    super(`El pedido cambió de etapa (estado actual: ${status})`);
    this.name = 'OrderStageChangedError';
  }
}

/**
 * Mueve un pedido pagado a cualquier etapa, también hacia atrás (modo de revisión).
 * No envía correos y deja el movimiento en `stageHistory`. `expectedStatus` es el
 * estado que se veía en pantalla: si ya es otro, no se toca nada.
 * Devuelve el pedido con los cambios aplicados.
 */
export async function moveOrderStage(orderId: string, to: OrderStage, expectedStatus: string): Promise<any> {
  const docRef = doc(db, 'orders', orderId);
  return runTransaction(db, async tx => {
    const snap = await tx.get(docRef);
    if (!snap.exists()) throw new Error('Order not found');
    const order = snap.data();
    if (order.status !== expectedStatus) throw new OrderStageChangedError(String(order.status));
    const change = stageChange(order, to, new Date().toISOString());
    if (!change) throw new Error(`No se puede pasar de ${order.status} a ${to}`);
    tx.update(docRef, { ...change.fields, stageHistory: arrayUnion(change.entry) });
    return { ...order, ...change.fields, stageHistory: [...(order.stageHistory || []), change.entry], id: orderId };
  });
}

/** El pedido ya no está en producción (p. ej. se marcó enviado desde otra pestaña). */
export class OrderNotInProductionError extends Error {
  constructor(public status: string) {
    super(`El pedido ya no está en producción (estado actual: ${status})`);
    this.name = 'OrderNotInProductionError';
  }
}

/**
 * Devuelve un pedido de «En Producción» a «Pagado», donde se puede volver a editar.
 * Se relee el pedido porque el panel puede estar desactualizado: uno ya enviado no
 * debe retroceder. Devuelve el estado en el que quedó.
 */
export async function returnOrderToPaid(orderId: string): Promise<string> {
  const docRef = doc(db, 'orders', orderId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error('Order not found');
  const order = snap.data();
  if (order.status !== 'en_produccion') throw new OrderNotInProductionError(String(order.status));
  const status = PAID_EDITABLE_STATUSES.includes(order.paidStatus) ? order.paidStatus : 'paid';
  await updateDoc(docRef, { status, updatedAt: new Date().toISOString() });
  return status;
}

export async function updateOrderDesign(
  orderId: string,
  userId: string,
  designData: any,
  onProgress?: (progress: number, count?: UploadCount) => void,
  allowShrink = false,
  signal?: AbortSignal,
  hooks?: UploadHooks
): Promise<SaveResult> {
  const orderRef = doc(db, 'orders', orderId);
  const folderPath = `orders/${userId}/${orderId}`;

  const productSnap = await getDoc(orderRef);
  if (!productSnap.exists()) throw new Error('Order not found');
  const existingData = productSnap.data();
  const productString = String(existingData.productType || existingData.product?.type || '').toLowerCase();

  // Pedido pagado: el número de páginas es lo cobrado. Se comprueba ANTES de
  // subir nada, con el diseño tal cual (una página por entrada de `photos`).
  const isPaidOrder = PAID_EDITABLE_STATUSES.includes(existingData.status);
  const paidPageCount = Array.isArray(existingData.pages) ? existingData.pages.length : 0;
  const isAlbumDesign = Array.isArray(designData.photos) && designData.photos.some((p: any) => Array.isArray(p));
  if (isPaidOrder && paidPageCount > 0 && isAlbumDesign && designData.photos.length !== paidPageCount) {
    throw new PageCountChangedError(paidPageCount, designData.photos.length);
  }

  const assets = await processDesignAssets(
    designData, productString, folderPath, designData.uploadedUrlMap || {}, onProgress, signal, hooks
  );

  if (isPaidOrder && paidPageCount > 0 && assets.finalPages.length > 0 && assets.finalPages.length !== paidPageCount) {
    throw new PageCountChangedError(paidPageCount, assets.finalPages.length);
  }

  if (assets.failures.length > 0) {
    throw new PhotoUploadError(assets.failures);
  }

  let cleanCustomization = { ...designData.customization };
  if (cleanCustomization.coverContent && cleanCustomization.coverContent.coverImage) {
    cleanCustomization = {
      ...cleanCustomization,
      coverContent: {
        ...cleanCustomization.coverContent,
        coverImage: 'uploaded',
      },
    };
  }

  const updatePayload: any = {
    coverData: assets.coverData,
    customization: cleanCustomization,
    photoCrops: designData.photoCrops || {},
    textBoxSlots: designData.textBoxSlots || {},
    pageLayouts: designData.pageLayouts || {},
    pageLayoutVariants: designData.pageLayoutVariants || {},
    pages: assets.finalPages,
    photos: buildFlatPhotoList(assets, designData),
    ...(assets.finalDrawer || existingData.photoDrawer ? { photoDrawer: assets.finalDrawer } : {}),
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
  };
  updatePayload.photoCount = countPersistedPhotos(updatePayload);

  const before = countKeptPhotos(existingData);
  const after = countKeptPhotos(updatePayload);
  if (before > 0) {
    if (after === 0) throw new PhotoLossError(before, 0);
    if (!allowShrink && before >= 10 && after < before * 0.5) {
      throw new PhotoLossError(before, after);
    }
  }

  const finalPayload = sanitizeForFirestore(JSON.parse(JSON.stringify(updatePayload)));
  assertNoLocalUrls(finalPayload);
  if (signal?.aborted) throw new SaveCancelledError();
  await updateDoc(orderRef, finalPayload);

  if (onProgress) onProgress(100);

  return { orderId, uploadedUrlMap: assets.newUrls };
}

export async function saveCompleteOrder(
  userId: string,
  designData: any,
  orderDetails: any,
  product: any,
  total: number,
  status: string = 'mock_paid'
) {
    const { shippingAddress, billingAddress } = orderDetails;
    const { orderId } = await createDraftOrder(userId, designData, product);
    await updateOrderAddresses(orderId, { shippingAddress, billingAddress }, total, status);
    return orderId;
}
