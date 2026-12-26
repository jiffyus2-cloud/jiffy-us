/**
 * Proporción (ancho/alto) de una foto guardada, descargando lo mínimo: el
 * navegador conoce el tamaño en cuanto llega la cabecera, y ahí se corta la
 * descarga. Se recuerda en este navegador para no volver a pedirla.
 */
const STORAGE_KEY = 'jiffy.imageAspects.v1';
const MAX_REMEMBERED = 4000;
const MAX_CONCURRENT = 4;
const TIMEOUT_MS = 30_000;

let remembered: Map<string, number> | null = null;
const inFlight = new Map<string, Promise<number | null>>();
const waiting: Array<() => void> = [];
let active = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

// El final de la URL lleva el token único de cada archivo de Storage.
const keyOf = (url: string) => url.slice(-90);

function load(): Map<string, number> {
  if (!remembered) {
    try {
      remembered = new Map(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
    } catch {
      remembered = new Map();
    }
  }
  return remembered;
}

function remember(url: string, aspect: number) {
  // Las fotos locales (blob:/data:) no sobreviven a la recarga.
  if (!/^https?:/.test(url)) return;
  load().set(keyOf(url), aspect);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(load()).slice(-MAX_REMEMBERED)));
    } catch { /* sin espacio o modo privado: solo se pierde el ahorro */ }
  }, 500);
}

function readAspect(url: string): Promise<number | null> {
  return new Promise(resolve => {
    const img = new Image();
    const finish = (aspect: number | null) => {
      clearInterval(poll);
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      img.src = '';
      resolve(aspect);
    };
    const check = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) finish(img.naturalWidth / img.naturalHeight);
    };
    const poll = setInterval(check, 50);
    const timer = setTimeout(() => finish(null), TIMEOUT_MS);
    img.onload = () => { check(); };
    img.onerror = () => finish(null);
    img.src = url;
  });
}

/** `null` si la foto no carga: no se puede saber, y no se recuerda. */
export function getImageAspect(url: string): Promise<number | null> {
  const known = load().get(keyOf(url));
  if (known) return Promise.resolve(known);
  const running = inFlight.get(url);
  if (running) return running;
  const task = (async () => {
    while (active >= MAX_CONCURRENT) await new Promise<void>(r => waiting.push(r));
    active++;
    try {
      const aspect = await readAspect(url);
      if (aspect) remember(url, aspect);
      return aspect;
    } finally {
      active--;
      inFlight.delete(url);
      waiting.shift()?.();
    }
  })();
  inFlight.set(url, task);
  return task;
}
