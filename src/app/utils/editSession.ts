/**
 * Sesión de edición en este dispositivo: lo que el cliente tiene abierto en el
 * editor, anotado a cada cambio.
 *
 * Por qué existe: el autoguardado al servidor espera 20 s y primero sube TODAS
 * las fotos, que con cientos de originales tarda muchos minutos. Si en ese rato
 * el navegador descarta la pestaña (falta de memoria, app en segundo plano), se
 * perdían el reparto en páginas, los textos y los recortes, aunque los bytes de
 * las fotos siguieran en photoStore. Aquí se guarda solo el diseño (texto y
 * referencias, pesa poco); las fotos se vuelven a enlazar por su firma.
 *
 * Como photoStore y uploadLedger, nada aquí lanza: si el almacenamiento falla,
 * la app sigue como antes.
 */
import { deleteDraft, getDraft, putDraft } from './draftDb';
import { PENDING_PHOTO_TTL_MS, loadPendingPhotos } from './photoStore';
import { registerPhotoSignature, signatureForUrl } from './uploadLedger';

export type SessionProduct = 'album' | 'calendar';

export interface SessionDesign {
  photos: string[][] | string[];
  photoCrops: Record<string, any>;
  textBoxSlots: Record<number, Record<number, any>>;
  pageLayouts: Record<number, any>;
  pageLayoutVariants: Record<number, number>;
  customization: any;
  /** Fotos sin colocar del lienzo en blanco (ver photoDrawer); `null` en los demás diseños. */
  photoDrawer?: string[] | null;
}

export interface EditSession {
  id: string;
  uid: string;
  savedAt: number;
  productType: SessionProduct;
  product: any;
  step: 'customization' | 'organize';
  /** Borrador del servidor que se está editando, si ya existe. */
  orderId: string | null;
  /** Pedido ya pagado que se está editando (páginas bloqueadas, sin autoguardado). */
  paidOrderId: string | null;
  design: SessionDesign;
  /** Foto local (`blob:`) → firma `nombre|tamaño|fecha`, para reencontrar sus bytes. */
  signatures: Record<string, string>;
  /** Foto local → URL de Storage ya subida. */
  uploadedUrlMap: Record<string, string>;
  /** Hay cambios que todavía no están en el servidor. */
  dirty: boolean;
  /** Último guardado en el servidor desde esta sesión. */
  serverSavedAt: number | null;
  /** Id reservado para el primer guardado: si llegó a crearse justo antes del corte, es este. */
  reservedOrderId: string | null;
  /** Altura de la página en el último cambio, para volver a ese punto del álbum. */
  scrollY?: number;
}

const isLocal = (url: unknown): url is string =>
  typeof url === 'string' && (url.startsWith('blob:') || url.startsWith('data:'));

// ── Funciones puras ─────────────────────────────────────────────────────────

export const coverImageOf = (design: SessionDesign): string | null => {
  const url = design.customization?.coverContent?.coverImage;
  return typeof url === 'string' && url ? url : null;
};

/** Fotos interiores locales del diseño (también las del cajón), sin repetir. */
export function localPhotosOf(design: SessionDesign): string[] {
  return Array.from(new Set([...(design.photos as any[]).flat(), ...(design.photoDrawer ?? [])].filter(isLocal)));
}

/** Cambia las URLs del diseño según el mapa; lo que no está en él queda igual. */
export function relinkDesign(design: SessionDesign, replace: Map<string, string>): SessionDesign {
  const swap = (url: string) => replace.get(url) ?? url;
  const photos = (design.photos as any[]).map(p => (Array.isArray(p) ? p.map(swap) : swap(p))) as SessionDesign['photos'];
  const relinked: SessionDesign = { ...design, photos, ...(design.photoDrawer ? { photoDrawer: design.photoDrawer.map(swap) } : {}) };
  const cover = coverImageOf(design);
  if (!cover || !replace.has(cover)) return relinked;
  return {
    ...relinked,
    customization: {
      ...design.customization,
      coverContent: { ...design.customization.coverContent, coverImage: swap(cover) },
    },
  };
}

export type ResumeDecision = 'local' | 'server' | 'drop';

/** Margen para relojes distintos entre dispositivos. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/**
 * ¿Qué versión manda al volver? Normalmente la local, que es la más nueva.
 * - `drop`: el pedido ya avanzó (se pagó, se envió…) y no se debe pisar, o se
 *   borró y aquí no quedaba nada sin guardar.
 * - `server`: aquí no quedó nada pendiente y alguien lo guardó después en otro sitio.
 * `order`: el pedido en el servidor, `'missing'` si ya no existe, `null` si no
 * hay pedido todavía o no se pudo leer (sin red). `editableStatuses`: estados en
 * los que ese pedido se puede seguir editando.
 */
export function decideResume(
  session: EditSession,
  order: { status?: string; updatedAt?: string } | 'missing' | null,
  editableStatuses: readonly string[],
): ResumeDecision {
  if (!order) return 'local';
  if (order === 'missing') return session.dirty && !session.paidOrderId ? 'local' : 'drop';
  if (order.status && !editableStatuses.includes(order.status)) return 'drop';
  const serverTime = order.updatedAt ? Date.parse(order.updatedAt) : NaN;
  if (!session.dirty && Number.isFinite(serverTime) && serverTime > (session.serverSavedAt ?? session.savedAt) + CLOCK_SKEW_MS) {
    return 'server';
  }
  return 'local';
}

/**
 * El equipo edita el pedido de un cliente: su sesión va aparte, para no
 * mezclarse con un diseño propio de esa misma cuenta.
 */
export const assistSessionUid = (uid: string) => `${uid}#assist`;

/**
 * ¿Se retoma la copia local de una asistencia tras recargarse la página? Solo
 * si es ese pedido, quedaban cambios y el cliente no lo guardó entre tanto.
 */
export function canResumeAssist(session: EditSession | null, order: { id: string; updatedAt?: string }): session is EditSession {
  if (!session?.dirty || (session.paidOrderId || session.orderId) !== order.id) return false;
  const serverTime = order.updatedAt ? Date.parse(order.updatedAt) : NaN;
  return !Number.isFinite(serverTime) || serverTime <= (session.serverSavedAt ?? 0) + CLOCK_SKEW_MS;
}

const AUTOSAVE_QUIET_MS = 20 * 1000;
const AUTOSAVE_MAX_WAIT_MS = 60 * 1000;

/**
 * Cuánto esperar para autoguardar en el servidor: 20 s sin cambios, pero nunca
 * más de un minuto desde el primero. Sin ese tope, quien edita sin parar
 * reiniciaba la espera con cada cambio y no guardaba nunca.
 */
export const autosaveDelay = (firstChangeAt: number, now: number): number =>
  Math.min(AUTOSAVE_QUIET_MS, Math.max(0, firstChangeAt + AUTOSAVE_MAX_WAIT_MS - now));

// ── Almacenamiento ──────────────────────────────────────────────────────────

const sessionKey = (uid: string) => `editing:${uid}`;
const coverKey = (uid: string) => `editing_cover:${uid}`;

/** La portada no está en photoStore (solo fotos interiores): su copia va aparte, una vez. */
let savedCover: string | null = null;
async function saveCover(uid: string, cover: string | null): Promise<void> {
  if (!cover?.startsWith('blob:') || savedCover === `${uid}|${cover}`) return;
  try {
    const blob = await (await fetch(cover)).blob();
    await putDraft(coverKey(uid), { url: cover, blob });
    savedCover = `${uid}|${cover}`;
  } catch { /* sin copia de la portada: queda la del servidor, si se subió */ }
}

// Las escrituras van en fila: una lenta no debe pisar a la siguiente.
let writes: Promise<unknown> = Promise.resolve();
const enqueueWrite = (work: () => Promise<unknown>): Promise<void> => {
  const run = writes.then(work).then(() => undefined, () => undefined);
  writes = run;
  return run;
};

export function saveEditSession(session: Omit<EditSession, 'savedAt' | 'signatures'>): Promise<void> {
  const signatures: Record<string, string> = {};
  for (const url of localPhotosOf(session.design)) {
    const signature = signatureForUrl(url);
    if (signature) signatures[url] = signature;
  }
  const row: EditSession = { ...session, signatures, savedAt: Date.now() };
  return enqueueWrite(async () => {
    await putDraft(sessionKey(session.uid), row);
    await saveCover(session.uid, coverImageOf(session.design));
  });
}

export async function loadEditSession(uid: string, ttlMs = PENDING_PHOTO_TTL_MS): Promise<EditSession | null> {
  try {
    await writes;
    const row = await getDraft<EditSession>(sessionKey(uid));
    if (!row || row.uid !== uid || !row.design) return null;
    if (row.savedAt < Date.now() - ttlMs) { void clearEditSession(uid); return null; }
    return row;
  } catch {
    return null;
  }
}

/** Borra la sesión. Con `id`, solo si sigue siendo esa (otra pestaña pudo abrir otra). */
export function clearEditSession(uid: string, id?: string): Promise<void> {
  return enqueueWrite(async () => {
    if (id && (await getDraft<EditSession>(sessionKey(uid)))?.id !== id) return;
    await deleteDraft(sessionKey(uid));
    await deleteDraft(coverKey(uid));
    savedCover = null;
  });
}

/**
 * Devuelve el diseño con las fotos otra vez utilizables. Tras una recarga todas
 * las `blob:` están muertas: cada una se rehace con sus bytes guardados en
 * photoStore y, si no están, se usa la copia que ya se subió a Storage. Lo que
 * no se pueda recuperar queda igual y el editor lo señala como «No se cargó».
 */
export async function reviveEditSession(session: EditSession): Promise<{ design: SessionDesign; uploadedUrlMap: Record<string, string> }> {
  const replace = new Map<string, string>();
  const uploadedUrlMap = { ...session.uploadedUrlMap };
  // Con firma en memoria la página no se recargó: esa `blob:` sigue viva.
  const dead = localPhotosOf(session.design).filter(url => signatureForUrl(url) === undefined);

  if (dead.length > 0) {
    const bySignature = new Map((await loadPendingPhotos(session.productType)).map(row => [row.signature, row.blob]));
    for (const url of dead) {
      const signature = session.signatures[url];
      const blob = signature ? bySignature.get(signature) : undefined;
      const remote = session.uploadedUrlMap[url];
      if (blob) {
        const fresh = URL.createObjectURL(blob);
        registerPhotoSignature(fresh, signature);
        replace.set(url, fresh);
        if (remote) uploadedUrlMap[fresh] = remote; // ya subida: no se repite
      } else if (remote) {
        replace.set(url, remote);
      }
    }
  }

  const cover = coverImageOf(session.design);
  if (cover?.startsWith('blob:') && !(await isBlobAlive(cover))) {
    const remote = session.uploadedUrlMap[cover];
    let fresh: string | null = null;
    try {
      const row = await getDraft<{ url: string; blob: Blob }>(coverKey(session.uid));
      if (row?.url === cover && row.blob) fresh = URL.createObjectURL(row.blob);
    } catch { /* se usa la subida */ }
    if (fresh) {
      replace.set(cover, fresh);
      if (remote) uploadedUrlMap[fresh] = remote;
    } else if (remote) {
      replace.set(cover, remote);
    }
  }

  return { design: relinkDesign(session.design, replace), uploadedUrlMap };
}

async function isBlobAlive(url: string): Promise<boolean> {
  try { await fetch(url); return true; } catch { return false; }
}

// ── ¿La página se recargó a mitad de la edición? ────────────────────────────
// La marca vive en sessionStorage (sobrevive a la recarga, no a cerrar la
// pestaña) y lleva la clave de la entrada del historial: una recarga conserva
// esa clave, mientras que llegar a /create por un enlace crea una nueva. Si el
// proceso de la pestaña murió, el navegador puede reabrir la dirección sin el
// estado del historial: React Router usa entonces la clave 'default'.

const MARK = 'jiffy_editing';
const NO_HISTORY_KEY = 'default';
const markValue = (historyKey: string, sessionId: string) => `${historyKey}|${sessionId}`;

export function markEditing(historyKey: string, sessionId: string): void {
  try { sessionStorage.setItem(MARK, markValue(historyKey, sessionId)); } catch { /* sin marca: se ofrecerá con un aviso */ }
}
export function wasReloadedWhileEditing(historyKey: string, sessionId: string): boolean {
  try {
    const mark = sessionStorage.getItem(MARK);
    if (!mark) return false;
    return mark === markValue(historyKey, sessionId) ||
      (historyKey === NO_HISTORY_KEY && mark.endsWith(`|${sessionId}`));
  } catch {
    return false;
  }
}
export function unmarkEditing(): void {
  try { sessionStorage.removeItem(MARK); } catch { /* nada */ }
}
