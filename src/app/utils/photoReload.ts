/**
 * Reintentos de las fotos del editor que no cargaron.
 *
 * Por qué existe: un solo fallo de carga dejaba la foto en «No se cargó» hasta
 * reemplazarla, aunque el archivo estuviera bien. Pasa sobre todo en la app
 * instalada: el sistema la suspende en segundo plano y, al volver, las primeras
 * descargas fallan porque la red todavía no está lista.
 */

/** Esperas antes de cada reintento automático. Una foto guardada depende de la red. */
const REMOTE_RETRY_DELAYS_MS = [1000, 3000, 8000];
/** Una foto local no: si falla dos veces hay que rehacerla desde su copia. */
const LOCAL_RETRY_DELAYS_MS = [300];

export const isRemotePhoto = (url: string) => /^https?:/i.test(url);

/** Espera antes del reintento número `attempt` (desde 0), o `null` si ya no quedan. */
export function photoRetryDelay(url: string, attempt: number): number | null {
  return (isRemotePhoto(url) ? REMOTE_RETRY_DELAYS_MS : LOCAL_RETRY_DELAYS_MS)[attempt] ?? null;
}

const reloadListeners = new Set<() => void>();
const loadedListeners = new Set<(url: string) => void>();

/** Vuelve a intentar todas las fotos que están en error. */
export function reloadFailedPhotos(): void {
  Array.from(reloadListeners).forEach(fn => fn());
}

const onVisible = () => { if (document.visibilityState === 'visible') reloadFailedPhotos(); };

/** La llama cada foto en error: avisa al pedir reintento, al volver la red o al volver a la app. */
export function onReloadFailedPhotos(fn: () => void): () => void {
  if (reloadListeners.size === 0) {
    window.addEventListener('online', reloadFailedPhotos);
    document.addEventListener('visibilitychange', onVisible);
  }
  reloadListeners.add(fn);
  return () => {
    reloadListeners.delete(fn);
    if (reloadListeners.size === 0) {
      window.removeEventListener('online', reloadFailedPhotos);
      document.removeEventListener('visibilitychange', onVisible);
    }
  };
}

/** Una foto (por su URL original) terminó de pintarse en el editor. */
export function notifyPhotoLoaded(url: string): void {
  loadedListeners.forEach(fn => fn(url));
}
export function onPhotoLoaded(fn: (url: string) => void): () => void {
  loadedListeners.add(fn);
  return () => { loadedListeners.delete(fn); };
}
