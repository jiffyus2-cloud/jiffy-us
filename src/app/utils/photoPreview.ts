/**
 * Vistas previas livianas para el editor de álbumes.
 *
 * Por qué existe: el editor pintaba cada foto con su archivo ORIGINAL. Una foto
 * de iPhone (12–48 MP) ocupa 50–190 MB ya decodificada, y el editor monta todas
 * las páginas del álbum a la vez: con un centenar de fotos WebKit superaba el
 * tope de memoria y mataba la página. En Safari salía «A problem repeatedly
 * occurred», y en la app instalada (PWA) iOS la reabría en su `start_url`, el
 * landing, perdiendo el álbum.
 *
 * Aquí se genera, de una en una, una copia JPEG pequeña de cada foto para
 * mostrarla en el editor. El original no se toca: es el que se sube y se
 * imprime. Si algo falla se devuelve la URL original, así que en el peor caso
 * el editor se comporta como antes.
 */

import { withDecodeSlot } from './decodeGate';

/** Lado largo de la vista previa: nítida en una página del editor, incluso a pantalla completa en el móvil. */
export const PREVIEW_MAX_DIM = 1000;

type Generator = (src: string) => Promise<string>;

interface Entry {
  promise: Promise<string>;
  resolve: (url: string) => void;
  /** Marcos que la quieren ahora mismo. */
  wanted: number;
  started: boolean;
}

const cache = new Map<string, Entry>();
let queue: string[] = [];
let running = false;
let generator: Generator = generatePreviewUrl;

/** Solo para pruebas: sustituye el generador real (que necesita DOM) y vacía la caché. */
export function __setPreviewGeneratorForTests(fn: Generator | null) {
  generator = fn ?? generatePreviewUrl;
  cache.clear();
  queue = [];
}

async function runQueue() {
  if (running) return;
  running = true;
  try {
    for (let src = queue.shift(); src !== undefined; src = queue.shift()) {
      const entry = cache.get(src);
      if (!entry) continue;
      entry.started = true;
      const url = await Promise.resolve(src).then(generator).catch(() => null);
      // Un fallo no se guarda: pudo ser la red, y la próxima petición debe reintentar.
      if (url === null && cache.get(src) === entry) cache.delete(src);
      entry.resolve(url ?? src);
    }
  } finally {
    running = false;
  }
}

/**
 * URL de la vista previa de `src`. Las peticiones se atienden de una en una
 * (cada una decodifica el original completo un instante) y se guardan en
 * caché, así que pedir la misma foto varias veces no repite el trabajo.
 * Nunca rechaza: ante cualquier fallo resuelve con `src`.
 */
export function getPhotoPreview(src: string): Promise<string> {
  const hit = cache.get(src);
  if (hit) { hit.wanted++; return hit.promise; }
  let resolve!: (url: string) => void;
  const promise = new Promise<string>(r => { resolve = r; });
  cache.set(src, { promise, resolve, wanted: 1, started: false });
  queue.push(src);
  void runQueue();
  return promise;
}

/**
 * El marco que la pidió se alejó o se cerró. Si nadie más la espera y aún no
 * había empezado, sale de la cola: al bajar rápido por un álbum largo, las
 * fotos en pantalla no esperan detrás de las cientos que ya pasaron.
 * `promise`: la que devolvió `getPhotoPreview`; si la copia ya se rehízo desde
 * entonces, no se toca la nueva.
 */
export function releasePhotoPreview(src: string, promise?: Promise<string>): void {
  const entry = cache.get(src);
  if (!entry || (promise && entry.promise !== promise)) return;
  entry.wanted = Math.max(0, entry.wanted - 1);
  if (entry.wanted > 0 || entry.started) return;
  cache.delete(src);
  queue = queue.filter(s => s !== src);
}

/** La copia guardada de `src` no se pudo pintar: la próxima petición la rehace. */
export function forgetPhotoPreview(src: string, badUrl: string): void {
  const entry = cache.get(src);
  if (!entry?.started) return;
  void entry.promise.then(url => {
    if (url === badUrl && cache.get(src) === entry) cache.delete(src);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Las fotos ya subidas viven en Storage: sin CORS el lienzo quedaría
    // «manchado» y toBlob lanzaría. Storage ya sirve CORS (lo usa el PDF).
    if (!src.startsWith('blob:') && !src.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('preview load failed'));
    img.src = src;
  });
}

async function generatePreviewUrl(src: string): Promise<string> {
  const img = await loadImage(src);
  try {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) return src;
    const scale = Math.min(1, PREVIEW_MAX_DIM / Math.max(w, h));
    // Ya es pequeña: no hay nada que ganar.
    if (scale >= 0.9) return src;
    // El turno cubre solo el dibujo (ahí se decodifica el original), no la
    // descarga: una red lenta no debe frenar a quien espera para decodificar.
    return await withDecodeSlot(() => drawPreview(img, w * scale, h * scale, src), { urgent: true });
  } finally {
    img.src = '';
  }
}

async function drawPreview(img: HTMLImageElement, w: number, h: number, src: string): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return src;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob ? URL.createObjectURL(blob) : src;
  } finally {
    // Safari no suelta el búfer del lienzo por sí solo.
    canvas.width = 0;
    canvas.height = 0;
  }
}
