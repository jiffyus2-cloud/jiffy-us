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

/** Lado largo de la vista previa: nítida en una página del editor, incluso a pantalla completa en el móvil. */
export const PREVIEW_MAX_DIM = 1000;

type Generator = (src: string) => Promise<string>;

const cache = new Map<string, Promise<string>>();
let queue: Promise<unknown> = Promise.resolve();
let generator: Generator = generatePreviewUrl;

/** Solo para pruebas: sustituye el generador real (que necesita DOM) y vacía la caché. */
export function __setPreviewGeneratorForTests(fn: Generator | null) {
  generator = fn ?? generatePreviewUrl;
  cache.clear();
  queue = Promise.resolve();
}

/**
 * URL de la vista previa de `src`. Las peticiones se atienden de una en una
 * (cada una decodifica el original completo un instante) y se guardan en
 * caché, así que pedir la misma foto varias veces no repite el trabajo.
 * Nunca rechaza: ante cualquier fallo resuelve con `src`.
 */
export function getPhotoPreview(src: string): Promise<string> {
  const hit = cache.get(src);
  if (hit) return hit;
  const run = queue.then(() => generator(src)).catch(() => src);
  queue = run.then(() => undefined, () => undefined);
  cache.set(src, run);
  return run;
}

/** Vista previa ya lista, sin esperar (para pintarla en el primer render si existe). */
export function peekPhotoPreview(src: string): Promise<string> | undefined {
  return cache.get(src);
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
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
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
  } finally {
    img.src = '';
  }
}
