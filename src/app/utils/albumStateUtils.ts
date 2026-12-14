// ============================================================================
// Album State Utilities
// ============================================================================
// Unified abstraction for all photo-ordering operations in PhotoOrganizer.
// The AlbumState type encapsulates all per-page data in a single object so
// every reordering operation keeps photos, crops, texts, layout, variant, and
// duplicate-detection signatures in sync atomically.
// ============================================================================

import type { PageVariantId } from './pageLayouts';
import { buildDistributionPlan, checkFeasibility, variantForAllowedSizes } from './pageDistribution';

export interface PageState {
  photos: string[];
  crops: Record<number, any>;     // photoIndex → crop data
  texts: Record<number, any>;     // photoIndex → text box data
  layout?: PageVariantId;
  variant?: number;
  signatures: string[];           // same length / order as photos
}

export type AlbumState = PageState[];

export interface AlbumConfig {
  allowedPhotosPerPage: number[]; // e.g. [1,2,3,4,9] or [1,2,3,4,6,9]
  maxPages: number;               // 250
}

/**
 * Avisos que una operación devuelve al llamante. Antes estas situaciones se
 * comunicaban con `alert()` desde dentro de estas funciones puras: bloqueaba el
 * hilo en mitad de una transformación de estado y hacía imposible testearlas.
 */
export type AlbumWarning =
  | { code: 'max_pages_reached'; unplacedPhotos: number }
  | { code: 'photos_moved'; count: number; toPage: number }
  | { code: 'photos_deleted'; count: number }
  | { code: 'refused_photo_deletion'; pages: number[] };

export interface AlbumOpResult {
  state: AlbumState;
  warnings: AlbumWarning[];
}

// ── helpers ──────────────────────────────────────────────────────────────────

export function getNextAllowed(count: number, allowed: number[]): number {
  for (const opt of allowed) {
    if (opt >= count) return opt;
  }
  return allowed[allowed.length - 1];
}

function maxPhotosPerPage(config: AlbumConfig): number {
  return config.allowedPhotosPerPage[config.allowedPhotosPerPage.length - 1];
}

/**
 * Cuántas fotos más caben desde `fromIndex` hasta el final, contando también las
 * páginas que todavía se podrían añadir (siempre de dos en dos: los álbumes
 * mantienen un número par de páginas).
 *
 * Se usa para decidir ANTES de tocar nada si una operación cabe. Sin esto, el
 * `splice` del excedente se ejecutaba primero y, al toparse con el límite de
 * páginas, esas fotos ya extraídas se descartaban para siempre.
 */
export function freeCapacityFrom(state: AlbumState, fromIndex: number, config: AlbumConfig): number {
  const max = maxPhotosPerPage(config);
  let capacity = 0;
  for (let i = Math.max(0, fromIndex); i < state.length; i++) {
    capacity += Math.max(0, max - state[i].photos.length);
  }
  const addable = Math.max(0, config.maxPages - state.length);
  return capacity + (addable - (addable % 2)) * max;
}

function countPhotos(state: AlbumState): number {
  return state.reduce((n, p) => n + p.photos.filter(ph => ph && ph.trim() !== '').length, 0);
}

function clonePage(page: PageState): PageState {
  return {
    photos: [...page.photos],
    crops: { ...page.crops },
    texts: { ...page.texts },
    layout: page.layout,
    variant: page.variant,
    signatures: [...page.signatures],
  };
}

function cloneState(state: AlbumState): AlbumState {
  return state.map(clonePage);
}

function blankPage(): PageState {
  return { photos: [], crops: {}, texts: {}, signatures: [] };
}

// ── compactar los huecos de una página ───────────────────────────────────────

/**
 * Último índice de slot que la página llega a usar. No basta con
 * `photos.length`: al borrar una foto se recortan los vacíos del final del
 * array, así que una caja de texto puede quedar en un índice posterior.
 */
function slotSpan(page: PageState): number {
  let span = page.photos.length;
  for (const key of Object.keys(page.texts)) {
    const idx = Number(key);
    if (Number.isFinite(idx) && idx + 1 > span) span = idx + 1;
  }
  return span;
}

/**
 * Cuántos slots de la página están ocupados. Un slot cuenta como ocupado si
 * tiene foto O si tiene caja de texto: los textos viven en un slot cuya foto es
 * `''`, y tratarlos como hueco los borraría.
 */
export function occupiedSlotCount(page: PageState): number {
  let count = 0;
  const span = slotSpan(page);
  for (let i = 0; i < span; i++) {
    const photo = page.photos[i];
    if ((photo && photo.trim() !== '') || page.texts[i] !== undefined) count++;
  }
  return count;
}

/**
 * Cierra los huecos de una página: los slots ocupados suben a las primeras
 * posiciones conservando su orden relativo, y sus crops, textos y firmas viajan
 * con ellos.
 *
 * Borrar una foto deja un `''` en su índice (ver handleRemovePhotoFromPage), y
 * las operaciones de excedente cortan por posición con `splice(newVariant)`.
 * Sin compactar antes, reducir el layout de una página con un hueco intermedio
 * descartaba una foto real y dejaba el hueco donde estaba.
 *
 * Devuelve el mismo `state` sin clonar si no hay nada que cerrar.
 * No toca `layout` ni `variant` (R3).
 */
export function compactPage(state: AlbumState, pageIndex: number): AlbumState {
  const page = state[pageIndex];
  if (!page) return state;

  const span = slotSpan(page);
  const occupied: number[] = [];
  for (let i = 0; i < span; i++) {
    const photo = page.photos[i];
    if ((photo && photo.trim() !== '') || page.texts[i] !== undefined) occupied.push(i);
  }

  const hasGaps = occupied.length !== page.photos.length || occupied.some((oldIdx, newIdx) => oldIdx !== newIdx);
  if (!hasGaps) return state;

  const next = cloneState(state);
  const target = next[pageIndex];

  const photos: string[] = [];
  const signatures: string[] = [];
  const crops: Record<number, any> = {};
  const texts: Record<number, any> = {};

  occupied.forEach((oldIdx, newIdx) => {
    photos.push(page.photos[oldIdx] ?? '');
    signatures.push(page.signatures[oldIdx] ?? '');
    if (page.crops[oldIdx] !== undefined) crops[newIdx] = page.crops[oldIdx];
    if (page.texts[oldIdx] !== undefined) texts[newIdx] = page.texts[oldIdx];
  });

  target.photos = photos;
  target.signatures = signatures;
  target.crops = crops;
  target.texts = texts;

  return next;
}

// ── converters ────────────────────────────────────────────────────────────────

export function fromPropsToAlbumState(
  photos: string[][],
  photoCrops: Record<string, any>,
  textBoxSlots: Record<number, Record<number, any>>,
  pageLayouts: Record<number, PageVariantId>,
  pageLayoutVariants: Record<number, number>,
  fileSignatures: string[][]
): AlbumState {
  const pageCount = photos.length;

  // Build per-page crop maps (use indexOf to handle multi-digit page indices)
  const cropsPerPage: Record<number, Record<number, any>> = {};
  for (const key of Object.keys(photoCrops)) {
    const dash = key.indexOf('-');
    if (dash === -1) continue;
    const pageNum = Number(key.substring(0, dash));
    const photoNum = Number(key.substring(dash + 1));
    if (!cropsPerPage[pageNum]) cropsPerPage[pageNum] = {};
    cropsPerPage[pageNum][photoNum] = photoCrops[key];
  }

  return Array.from({ length: pageCount }, (_, i) => ({
    photos: [...(photos[i] ?? [])],
    crops: { ...(cropsPerPage[i] ?? {}) },
    texts: { ...(textBoxSlots[i] ?? {}) },
    layout: pageLayouts[i],
    variant: pageLayoutVariants[i],
    signatures: [...(fileSignatures[i] ?? [])],
  }));
}

export function fromAlbumStateToProps(state: AlbumState): {
  photos: string[][];
  photoCrops: Record<string, any>;
  textBoxSlots: Record<number, Record<number, any>>;
  pageLayouts: Record<number, PageVariantId>;
  pageLayoutVariants: Record<number, number>;
  fileSignatures: string[][];
} {
  const photos: string[][] = [];
  const photoCrops: Record<string, any> = {};
  const textBoxSlots: Record<number, Record<number, any>> = {};
  const pageLayouts: Record<number, PageVariantId> = {};
  const pageLayoutVariants: Record<number, number> = {};
  const fileSignatures: string[][] = [];

  state.forEach((page, i) => {
    photos.push([...page.photos]);
    fileSignatures.push([...page.signatures]);

    for (const photoIdx of Object.keys(page.crops)) {
      photoCrops[`${i}-${photoIdx}`] = page.crops[Number(photoIdx)];
    }

    if (Object.keys(page.texts).length > 0) {
      textBoxSlots[i] = { ...page.texts };
    }

    if (page.layout !== undefined) {
      pageLayouts[i] = page.layout;
    }

    if (page.variant !== undefined) {
      pageLayoutVariants[i] = page.variant;
    }
  });

  return { photos, photoCrops, textBoxSlots, pageLayouts, pageLayoutVariants, fileSignatures };
}

// ── swap photos within a page ─────────────────────────────────────────────────

export function swapPhotosOnPage(
  state: AlbumState,
  pageIndex: number,
  fromIdx: number,
  toIdx: number
): AlbumState {
  if (fromIdx === toIdx) return state;

  const next = cloneState(state);
  const page = next[pageIndex];

  // Pad arrays to cover both indices
  while (page.photos.length <= Math.max(fromIdx, toIdx)) {
    page.photos.push('');
    page.signatures.push('');
  }

  // Swap photos and signatures
  [page.photos[fromIdx], page.photos[toIdx]] = [page.photos[toIdx], page.photos[fromIdx]];
  [page.signatures[fromIdx], page.signatures[toIdx]] = [page.signatures[toIdx], page.signatures[fromIdx]];

  // Swap crops
  const cA = page.crops[fromIdx];
  const cB = page.crops[toIdx];
  if (cB !== undefined) page.crops[fromIdx] = cB; else delete page.crops[fromIdx];
  if (cA !== undefined) page.crops[toIdx] = cA; else delete page.crops[toIdx];

  // Swap texts
  const tA = page.texts[fromIdx];
  const tB = page.texts[toIdx];
  if (tB !== undefined) page.texts[fromIdx] = tB; else delete page.texts[fromIdx];
  if (tA !== undefined) page.texts[toIdx] = tA; else delete page.texts[toIdx];

  // Trim trailing empty slots — pero nunca uno con texto: al cambiar la foto
  // del último marco por un texto, el texto queda en ese marco «sin foto» y
  // recortarlo lo borraba.
  while (
    page.photos.length > 0 &&
    (!page.photos[page.photos.length - 1] || page.photos[page.photos.length - 1].trim() === '') &&
    page.texts[page.photos.length - 1] === undefined
  ) {
    const lastIdx = page.photos.length - 1;
    page.photos.pop();
    page.signatures.pop();
    delete page.crops[lastIdx];
  }

  return next;
}

// ── insert blank pages at an arbitrary position ───────────────────────────────

export function insertBlankPages(state: AlbumState, afterIndex: number, count: number): AlbumState {
  const next = cloneState(state);
  const blanks = Array.from({ length: count }, () => blankPage());
  next.splice(afterIndex + 1, 0, ...blanks);
  return next;
}

// ── move a single photo (with its crop/text/signature) to another page ───────

export function movePhotoToPage(
  state: AlbumState,
  fromPage: number,
  fromPhoto: number,
  toPage: number,
  config: AlbumConfig
): { state: AlbumState; success: boolean } {
  if (fromPage === toPage) return { state, success: false };
  if (!state[fromPage] || !state[toPage]) return { state, success: false };

  const photo = state[fromPage].photos[fromPhoto];
  if (!photo || photo.trim() === '') return { state, success: false };

  // Determine target slot before mutating anything, so a full target page
  // is rejected without touching the source page at all.
  const maxAllowed = config.allowedPhotosPerPage[config.allowedPhotosPerPage.length - 1];
  const targetPhotos = state[toPage].photos;
  let targetIdx = targetPhotos.findIndex(p => !p || p.trim() === '');
  if (targetIdx === -1) {
    if (targetPhotos.length >= maxAllowed) return { state, success: false };
    targetIdx = targetPhotos.length;
  }

  const next = cloneState(state);
  const source = next[fromPage];
  const target = next[toPage];

  const crop = source.crops[fromPhoto];
  const text = source.texts[fromPhoto];
  const sig = source.signatures[fromPhoto];

  // Blank the source slot (mirrors handleRemovePhotoFromPage: positional
  // slots are not shifted, only trailing empties are trimmed).
  source.photos[fromPhoto] = '';
  delete source.crops[fromPhoto];
  delete source.texts[fromPhoto];
  source.signatures[fromPhoto] = '';

  while (
    source.photos.length > 0 &&
    (!source.photos[source.photos.length - 1] || source.photos[source.photos.length - 1].trim() === '')
  ) {
    const lastIdx = source.photos.length - 1;
    source.photos.pop();
    source.signatures.pop();
    delete source.crops[lastIdx];
    delete source.texts[lastIdx];
  }

  while (target.photos.length <= targetIdx) {
    target.photos.push('');
    target.signatures.push('');
  }
  target.photos[targetIdx] = photo;
  target.signatures[targetIdx] = sig ?? '';
  if (crop !== undefined) target.crops[targetIdx] = crop;
  if (text !== undefined) target.texts[targetIdx] = text;

  const neededVariant = getNextAllowed(target.photos.length, config.allowedPhotosPerPage);
  const prevVariant = target.variant ?? neededVariant;
  target.variant = Math.min(Math.max(prevVariant, neededVariant), maxAllowed);

  // Defensive check: the destination page must actually contain the photo we
  // just moved. If not, fail loudly instead of silently "losing" the photo.
  if (target.photos[targetIdx] !== photo) {
    throw new Error('movePhotoToPage: fallo al colocar la foto en la página destino');
  }

  return { state: next, success: true };
}

// ── move several photos to another page ──────────────────────────────────────
// Cuántas fotos más caben en una página: huecos vacíos + lo que puede crecer
// hasta el diseño más grande permitido. Es la misma regla que movePhotoToPage.
export function photoRoomOnPage(state: AlbumState, page: number, config: AlbumConfig): number {
  const target = state[page];
  if (!target) return 0;
  const maxAllowed = config.allowedPhotosPerPage[config.allowedPhotosPerPage.length - 1];
  const empty = target.photos.filter(p => !p || p.trim() === '').length;
  return empty + Math.max(0, maxAllowed - target.photos.length);
}

// Mueve varias fotos (con su recorte, texto y firma) de una página a otra.
// Todo o nada: si en el destino no caben todas, no toca nada y devuelve
// `room` (cuántas sí caben) para que la interfaz lo explique. Los huecos que
// dejan en el origen quedan vacíos, igual que al enviar una sola foto.
export function movePhotosToPage(
  state: AlbumState,
  fromPage: number,
  photoIdxs: number[],
  toPage: number,
  config: AlbumConfig
): { state: AlbumState; success: boolean; moved: number; room: number } {
  const room = photoRoomOnPage(state, toPage, config);
  if (fromPage === toPage || !state[fromPage] || !state[toPage]) return { state, success: false, moved: 0, room };

  const source = state[fromPage].photos;
  const idxs = [...new Set(photoIdxs)]
    .filter(i => source[i] && source[i].trim() !== '')
    .sort((a, b) => a - b);
  if (idxs.length === 0 || idxs.length > room) return { state, success: false, moved: 0, room };

  // Vaciar un hueco del origen no desplaza los demás (solo se recortan los
  // vacíos del final), así que los índices siguen siendo válidos en cada paso.
  let next = state;
  for (const i of idxs) {
    const r = movePhotoToPage(next, fromPage, i, toPage, config);
    if (!r.success) return { state, success: false, moved: 0, room };
    next = r.state;
  }
  return { state: next, success: true, moved: idxs.length, room };
}

// ── swap two slots on different pages ────────────────────────────────────────
// Intercambia el contenido completo de dos huecos (foto, recorte, texto y firma)
// entre páginas distintas. A diferencia de movePhotoToPage, funciona aunque la
// página destino esté llena: ninguna página cambia su número de huecos. Si el
// hueco destino está vacío, la foto simplemente pasa a ese hueco.

export function swapPhotosBetweenPages(
  state: AlbumState,
  pageA: number,
  idxA: number,
  pageB: number,
  idxB: number
): AlbumState {
  if (pageA === pageB) return swapPhotosOnPage(state, pageA, idxA, idxB);
  if (!state[pageA] || !state[pageB]) return state;

  const next = cloneState(state);
  const a = next[pageA];
  const b = next[pageB];

  const take = (p: PageState, i: number) => ({
    photo: p.photos[i] ?? '',
    sig: p.signatures[i] ?? '',
    crop: p.crops[i],
    text: p.texts[i],
  });
  const put = (p: PageState, i: number, s: ReturnType<typeof take>) => {
    while (p.photos.length <= i) p.photos.push('');
    while (p.signatures.length < p.photos.length) p.signatures.push('');
    p.photos[i] = s.photo;
    p.signatures[i] = s.sig;
    if (s.crop !== undefined) p.crops[i] = s.crop; else delete p.crops[i];
    if (s.text !== undefined) p.texts[i] = s.text; else delete p.texts[i];
  };

  const slotA = take(a, idxA);
  const slotB = take(b, idxB);
  put(a, idxA, slotB);
  put(b, idxB, slotA);

  // Sin recortar los vacíos del final: el largo del arreglo cuenta para cuántos
  // huecos se dibujan, y un intercambio no debe encoger el diseño de ninguna página.
  return next;
}

// ── swap two pages ────────────────────────────────────────────────────────────

export function swapPages(state: AlbumState, a: number, b: number): AlbumState {
  if (a === b) return state;
  const next = cloneState(state);
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

// ── move page to a different index ────────────────────────────────────────────

export function movePageToIndex(state: AlbumState, fromIdx: number, toIdx: number): AlbumState {
  if (fromIdx === toIdx) return state;
  const next = cloneState(state);
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

// ── move several pages next to a target page ──────────────────────────────────
// Saca las páginas elegidas (en su orden actual en el álbum, sin importar el
// orden en que se tocaron) y las inserta juntas, como bloque, antes o después
// de `targetIdx`. La página destino no puede estar entre las elegidas. No cambia
// el número de páginas ni toca su contenido.

export function movePagesToIndex(
  state: AlbumState,
  indices: number[],
  targetIdx: number,
  position: 'before' | 'after'
): AlbumState {
  const picked = [...new Set(indices)]
    .filter(i => i >= 0 && i < state.length)
    .sort((a, b) => a - b);
  if (picked.length === 0 || picked.includes(targetIdx) || !state[targetIdx]) return state;

  const next = cloneState(state);
  const target = next[targetIdx];
  const pickedSet = new Set(picked);
  const moved = picked.map(i => next[i]);
  const rest = next.filter((_, i) => !pickedSet.has(i));
  const at = rest.indexOf(target) + (position === 'after' ? 1 : 0);
  rest.splice(at, 0, ...moved);
  return rest;
}

// ── delete overflow (shrink variant, discard excess photos) ───────────────────

export function deleteOverflow(state: AlbumState, pageIndex: number, newVariant: number): AlbumOpResult {
  const next = cloneState(state);
  const page = next[pageIndex];

  // Remove photos beyond newVariant
  const removed = page.photos.splice(newVariant);
  page.signatures.splice(newVariant);

  removed.forEach((_, i) => {
    const oldIdx = newVariant + i;
    delete page.crops[oldIdx];
    delete page.texts[oldIdx];
  });

  page.variant = newVariant;

  const deleted = removed.filter(p => p && p.trim() !== '').length;
  return {
    state: next,
    warnings: deleted > 0 ? [{ code: 'photos_deleted', count: deleted }] : [],
  };
}

// ── move overflow to a specific target page ───────────────────────────────────

export function moveOverflowToPage(
  state: AlbumState,
  pageIndex: number,
  newVariant: number,
  targetPage: number,
  config: AlbumConfig,
  onPageCountChange?: (count: number) => void
): AlbumOpResult {
  const maxAllowed = maxPhotosPerPage(config);
  const overflowCount = Math.max(0, state[pageIndex].photos.length - newVariant);

  // Precomprobación: si el álbum tendría que crecer más allá de maxPages para
  // alojar la página destino, no tocamos NADA. Antes el splice ya se había
  // ejecutado a estas alturas y el excedente se perdía.
  if (overflowCount > 0 && targetPage >= state.length) {
    const pagesNeeded = targetPage + 1 - state.length;
    const pagesAvailable = Math.max(0, config.maxPages - state.length);
    if (pagesNeeded > pagesAvailable - (pagesAvailable % 2)) {
      return { state, warnings: [{ code: 'max_pages_reached', unplacedPhotos: overflowCount }] };
    }
  }

  const next = cloneState(state);
  const source = next[pageIndex];

  // Extract overflow items from source
  const overflowPhotos = source.photos.splice(newVariant);
  const overflowSigs = source.signatures.splice(newVariant);
  const overflowData = overflowPhotos.map((photo, i) => {
    const oldIdx = newVariant + i;
    const crop = source.crops[oldIdx];
    const text = source.texts[oldIdx];
    delete source.crops[oldIdx];
    delete source.texts[oldIdx];
    return { photo, sig: overflowSigs[i] ?? '', crop, text };
  });

  source.variant = newVariant;

  if (overflowData.length === 0) return { state: next, warnings: [] };

  // Ensure target page exists (expand album if needed)
  while (next.length <= targetPage) {
    next.push(blankPage(), blankPage());
    onPageCountChange?.(next.length);
  }

  const target = next[targetPage];
  const baseIdx = target.photos.length;

  // Append overflow to target
  overflowData.forEach(({ photo, sig, crop, text }, i) => {
    target.photos.push(photo);
    target.signatures.push(sig);
    if (crop !== undefined) target.crops[baseIdx + i] = crop;
    if (text !== undefined) target.texts[baseIdx + i] = text;
  });

  // Ensure target variant covers the new count (R1: never hide photos)
  const minNeeded = getNextAllowed(target.photos.length, config.allowedPhotosPerPage);
  const prevVariant = target.variant ?? minNeeded;
  target.variant = Math.min(Math.max(prevVariant, minNeeded), maxAllowed);

  const moved: AlbumWarning = {
    code: 'photos_moved',
    count: overflowData.filter(d => d.photo && d.photo.trim() !== '').length,
    toPage: targetPage,
  };

  // If target still overflows after capping, cascade the remainder
  if (target.photos.length > maxAllowed) {
    const cascaded = rippleShift(next, targetPage, maxAllowed, config, onPageCountChange);
    // La cascada no cupo: revertimos la operación completa en vez de dejar el
    // estado a medias con fotos perdidas por el camino.
    if (cascaded.warnings.some(w => w.code === 'max_pages_reached')) {
      return { state, warnings: cascaded.warnings };
    }
    return { state: cascaded.state, warnings: [moved, ...cascaded.warnings] };
  }

  return { state: next, warnings: [moved] };
}

// ── ripple shift (cascade overflow downstream) ────────────────────────────────

export function rippleShift(
  state: AlbumState,
  startIndex: number,
  newVariant: number,
  config: AlbumConfig,
  onPageCountChange?: (count: number) => void
): AlbumOpResult {
  const maxAllowed = maxPhotosPerPage(config);

  // Precomprobación (ver freeCapacityFrom): o cabe todo, o no se toca nada.
  const overflowCount = Math.max(0, state[startIndex].photos.length - newVariant);
  if (overflowCount > freeCapacityFrom(state, startIndex + 1, config)) {
    return { state, warnings: [{ code: 'max_pages_reached', unplacedPhotos: overflowCount }] };
  }

  const next = cloneState(state);

  // Phase 1 — extract overflow from startIndex
  const source = next[startIndex];
  const overflowPhotos = source.photos.splice(newVariant);
  const overflowSigs = source.signatures.splice(newVariant);
  const overflowData = overflowPhotos.map((photo, i) => {
    const oldIdx = newVariant + i;
    const crop = source.crops[oldIdx];
    const text = source.texts[oldIdx];
    delete source.crops[oldIdx];
    delete source.texts[oldIdx];
    return { photo, sig: overflowSigs[i] ?? '', crop, text };
  });
  // R3: source layout is preserved; only variant changes
  source.variant = newVariant;

  // Phase 2 — cascade
  let p = startIndex + 1;
  let pending = overflowData;
  let hitLimit = false;

  while (pending.length > 0) {
    // Expand album by two pages if needed (albums must stay even-count)
    if (p >= next.length) {
      if (next.length >= config.maxPages) {
        hitLimit = true;
        break;
      }
      next.push(blankPage(), blankPage());
      onPageCountChange?.(next.length);
    }

    const page = next[p];
    const insertCount = pending.length;
    const existingCount = page.photos.length;

    // Shift existing data right to make room at position 0 (process high→low)
    for (let i = existingCount - 1; i >= 0; i--) {
      const newI = i + insertCount;
      if (page.crops[i] !== undefined) {
        page.crops[newI] = page.crops[i];
        delete page.crops[i];
      }
      if (page.texts[i] !== undefined) {
        page.texts[newI] = page.texts[i];
        delete page.texts[i];
      }
    }

    // Insert pending photos at the beginning
    page.photos = [...pending.map(d => d.photo), ...page.photos];
    page.signatures = [...pending.map(d => d.sig), ...page.signatures];
    pending.forEach((d, i) => {
      if (d.crop !== undefined) page.crops[i] = d.crop;
      if (d.text !== undefined) page.texts[i] = d.text;
    });

    // R1: if count > maxAllowed, extract new overflow and continue cascade
    if (page.photos.length > maxAllowed) {
      const newOverflowPhotos = page.photos.splice(maxAllowed);
      const newOverflowSigs = page.signatures.splice(maxAllowed);
      pending = newOverflowPhotos.map((photo, i) => {
        const oldIdx = maxAllowed + i;
        const crop = page.crops[oldIdx];
        const text = page.texts[oldIdx];
        delete page.crops[oldIdx];
        delete page.texts[oldIdx];
        return { photo, sig: newOverflowSigs[i] ?? '', crop, text };
      });
      page.variant = maxAllowed;
    } else {
      // R2: new variant = max(prevVariant, getNextAllowed(count))
      const minNeeded = getNextAllowed(page.photos.length, config.allowedPhotosPerPage);
      const prevVariant = page.variant ?? minNeeded;
      page.variant = Math.max(prevVariant, minNeeded);
      pending = [];
    }
    // R3: page.layout is never touched

    p++;
  }

  // Cinturón de seguridad: si algo quedó sin colocar (la precomprobación debería
  // haberlo impedido), devolvemos el estado ORIGINAL. Nunca un estado intermedio
  // al que le faltan fotos.
  if (hitLimit || pending.length > 0) {
    return {
      state,
      warnings: [{ code: 'max_pages_reached', unplacedPhotos: pending.length }],
    };
  }

  return { state: next, warnings: [] };
}

// ── delete pages ──────────────────────────────────────────────────────────────

/**
 * Borra páginas por índice reindexando crops/textos/layouts de forma atómica.
 * Sustituye el reindexado manual que había en PhotoOrganizer, que parseaba las
 * claves `"pagina-foto"` con `split('-')[1]` y se rompía con índices de dos cifras.
 *
 * Con `allowPhotoDeletion` a false (el valor por defecto) la operación es un no-op
 * si alguna página objetivo contiene fotos: borrar fotos siempre debe ser una
 * decisión explícita del usuario, nunca un efecto colateral.
 */
export function deletePages(
  state: AlbumState,
  indices: number[],
  opts?: { allowPhotoDeletion?: boolean }
): AlbumOpResult {
  const unique = Array.from(new Set(indices)).filter(i => i >= 0 && i < state.length);
  if (unique.length === 0) return { state, warnings: [] };

  const withPhotos = unique.filter(i =>
    state[i].photos.some(p => p && p.trim() !== '') || Object.keys(state[i].texts).length > 0
  );

  if (withPhotos.length > 0 && !opts?.allowPhotoDeletion) {
    return { state, warnings: [{ code: 'refused_photo_deletion', pages: withPhotos }] };
  }

  const toDelete = new Set(unique);
  const next = state.filter((_, i) => !toDelete.has(i)).map(clonePage);

  const deletedPhotos = unique.reduce(
    (n, i) => n + state[i].photos.filter(p => p && p.trim() !== '').length,
    0
  );

  return {
    state: next,
    warnings: deletedPhotos > 0 ? [{ code: 'photos_deleted', count: deletedPhotos }] : [],
  };
}

// ── album size / config change ────────────────────────────────────────────────

/**
 * Qué pasaría al aplicar una configuración distinta (p. ej. pasar de un álbum
 * cuadrado, que admite hasta 9 fotos por página, a uno horizontal que solo admite 6).
 */
export function analyzeConfigChange(
  state: AlbumState,
  to: AlbumConfig
): { pagesAffected: number[]; photosAtRisk: number; estimatedNewPages: number } {
  const max = maxPhotosPerPage(to);
  const pagesAffected: number[] = [];
  let photosAtRisk = 0;

  state.forEach((page, i) => {
    const real = page.photos.filter(p => p && p.trim() !== '').length;
    if (real > max) {
      pagesAffected.push(i);
      photosAtRisk += real - max;
    }
  });

  // Las páginas se añaden de dos en dos.
  const free = state.reduce((n, p) => n + Math.max(0, max - p.photos.length), 0);
  const stillNeeded = Math.max(0, photosAtRisk - free);
  const estimatedNewPages = Math.ceil(Math.ceil(stillNeeded / max) / 2) * 2;

  return { pagesAffected, photosAtRisk, estimatedNewPages };
}

/**
 * Redistribuye el álbum para que quepa en la nueva configuración sin ocultar ni
 * perder ninguna foto. Delega en `rippleShift` en vez de reimplementar la cascada.
 */
export function migrateAlbumToConfig(
  state: AlbumState,
  to: AlbumConfig,
  onPageCountChange?: (count: number) => void
): AlbumOpResult {
  const max = maxPhotosPerPage(to);
  const before = countPhotos(state);
  let current = state;

  for (let i = 0; i < current.length; i++) {
    if (current[i].photos.length <= max) continue;
    const result = rippleShift(current, i, max, to, onPageCountChange);
    if (result.warnings.some(w => w.code === 'max_pages_reached')) {
      // No cabe: devolvemos el estado original intacto.
      return { state, warnings: result.warnings };
    }
    current = result.state;
  }

  // Normalizar variantes para que ninguna página oculte fotos (R1/R2).
  const normalized = current.map(page => {
    const needed = getNextAllowed(page.photos.length, to.allowedPhotosPerPage);
    const prev = page.variant ?? needed;
    return { ...clonePage(page), variant: Math.min(Math.max(prev, needed), max) };
  });

  if (countPhotos(normalized) !== before) {
    // Invariante rota: preferimos no aplicar nada antes que perder fotos.
    return { state, warnings: [{ code: 'max_pages_reached', unplacedPhotos: before - countPhotos(normalized) }] };
  }

  return { state: normalized, warnings: [] };
}

// ── pull shift (fill gap by pulling from next pages) ─────────────────────────

export function pullShift(
  state: AlbumState,
  startIndex: number,
  newVariant: number,
  config: AlbumConfig
): AlbumState {
  const next = cloneState(state);
  const sourcePage = next[startIndex];

  let gap = newVariant - sourcePage.photos.length;
  let p = startIndex;

  while (gap > 0 && p < next.length - 1) {
    const nextPage = next[p + 1];
    const pullCount = Math.min(gap, nextPage.photos.length);
    if (pullCount === 0) break;

    // Extract first pullCount items from nextPage
    const pulledPhotos = nextPage.photos.splice(0, pullCount);
    const pulledSigs = nextPage.signatures.splice(0, pullCount);
    const pulledData = pulledPhotos.map((photo, i) => {
      const crop = nextPage.crops[i];
      const text = nextPage.texts[i];
      delete nextPage.crops[i];
      delete nextPage.texts[i];
      return { photo, sig: pulledSigs[i] ?? '', crop, text };
    });

    // Reindex remaining items on nextPage (ascending order)
    const remaining = nextPage.photos.length;
    for (let i = 0; i < remaining; i++) {
      const oldIdx = i + pullCount;
      if (nextPage.crops[oldIdx] !== undefined) {
        nextPage.crops[i] = nextPage.crops[oldIdx];
        delete nextPage.crops[oldIdx];
      } else {
        delete nextPage.crops[i];
      }
      if (nextPage.texts[oldIdx] !== undefined) {
        nextPage.texts[i] = nextPage.texts[oldIdx];
        delete nextPage.texts[oldIdx];
      } else {
        delete nextPage.texts[i];
      }
    }
    // P3: nextPage.layout is never touched
    // P2: update nextPage variant
    nextPage.variant = getNextAllowed(nextPage.photos.length, config.allowedPhotosPerPage);

    // Append pulled items to current page (p)
    const currentPage = next[p];
    const baseIdx = currentPage.photos.length;
    pulledData.forEach(({ photo, sig, crop, text }, i) => {
      currentPage.photos.push(photo);
      currentPage.signatures.push(sig);
      if (crop !== undefined) currentPage.crops[baseIdx + i] = crop;
      if (text !== undefined) currentPage.texts[baseIdx + i] = text;
    });

    gap -= pullCount; // P1: continue pulling if gap not yet filled
    p++;
  }

  // R3: startIndex layout is never touched; only variant changes
  sourcePage.variant = newVariant;
  return next;
}

// ── reparto inicial de fotos entre páginas ───────────────────────────────────

/** Una foto con su firma de duplicado; las dos viajan siempre juntas. */
export interface DistributableItem {
  photo: string;
  signature: string;
}

/**
 * Límites que el reparto acepta además del tope de páginas del álbum. Por
 * defecto rigen los del álbum entero (40 páginas y 40 fotos como mínimo); un
 * lote que se añade a un álbum ya montado es mucho más pequeño y los relaja.
 */
export interface DistributeOptions {
  minPages?: number;
  minPhotos?: number;
  maxPages?: number;
}

/**
 * Reparte `items` entre `totalPages` páginas siguiendo las reglas de
 * pageDistribution: cada página recibe un número de fotos que el pliego sabe
 * maquetar, la primera va sola siempre que se pueda, no se repiten tamaños
 * seguidos salvo el mayoritario y se usan las menos páginas de 3 posibles.
 *
 * Devuelve **null** cuando esa combinación de fotos y páginas no tiene solución
 * exacta (p. ej. 599 fotos en 100 páginas horizontales). Antes se repartía "a
 * ojo" y siempre salía algo; ahora quien llame tiene que avisar al usuario, no
 * redondear el número de páginas ni dejar fotos fuera.
 *
 * Es EL MISMO reparto que se hace al crear el álbum (`handleFinalizeSetup` en
 * PhotoOrganizer.tsx lo llama tras ordenar las fotos), extraído aquí para que
 * "reorganizar" desde el editor dé exactamente el mismo resultado que la primera
 * carga y para poder testearlo sin montar el componente.
 *
 * Devuelve páginas limpias: sin recortes, sin cajas de texto y sin layout ni
 * variante fijados — igual que un álbum recién creado, donde la variante se
 * deduce de cuántas fotos quedaron en cada página.
 */
export function distributePhotosAcrossPages(
  items: DistributableItem[],
  totalPages: number,
  config: AlbumConfig,
  opts: DistributeOptions = {}
): AlbumState | null {
  const variant = variantForAllowedSizes(config.allowedPhotosPerPage);
  if (!variant) return null;

  const plan = buildDistributionPlan(items.length, totalPages, variant, { maxPages: config.maxPages, ...opts });
  if (!plan) return null;

  const queue = [...items];
  return plan.sizes.map(size => {
    const page = blankPage();
    for (let i = 0; i < size; i++) {
      const item = queue.shift();
      if (!item) break;
      page.photos.push(item.photo);
      page.signatures.push(item.signature);
    }
    return page;
  });
}

/**
 * Rehace el álbum entero: coge todas las fotos que hay ahora (en el orden en
 * que están, saltándose huecos) y las vuelve a repartir en `totalPages` páginas
 * como en la carga inicial.
 *
 * DESTRUCTIVO a propósito: se pierden recortes, cajas de texto, diseños de
 * página y el orden manual. No se pierde ninguna foto — esa es la invariante que
 * cubren los tests. Quien lo llame debe pedir confirmación explícita antes.
 *
 * Con `reverse` las fotos entran al revés (Z → A): la última del álbum pasa a
 * ser la primera. El reparto en páginas es el mismo; solo cambia la secuencia.
 *
 * Devuelve null si esas fotos no caben exactamente en ese número de páginas; en
 * ese caso el álbum se queda como estaba.
 */
export function redistributeAlbum(
  state: AlbumState,
  totalPages: number,
  config: AlbumConfig,
  opts: { reverse?: boolean } = {}
): AlbumState | null {
  const items: DistributableItem[] = [];
  for (const page of state) {
    page.photos.forEach((photo, i) => {
      if (photo && photo.trim() !== '') {
        items.push({ photo, signature: page.signatures[i] ?? '' });
      }
    });
  }
  if (opts.reverse) items.reverse();
  return distributePhotosAcrossPages(items, totalPages, config);
}

/**
 * Cambia la URL de una foto dejando TODO lo demás en su sitio: la posición
 * dentro de la página, su recorte, su caja de texto y su firma.
 *
 * Lo usa la recuperación de `blob:` muertas — cuando iOS descarta la pestaña,
 * la URL deja de resolver pero los bytes siguen en IndexedDB, así que se crea
 * una URL nueva sobre el mismo hueco. Va por AlbumState (y no por un
 * `photos.map` suelto) para que recortes y textos, que van indexados por
 * posición, no se despeguen de su foto.
 */
export function replacePhotoUrl(state: AlbumState, oldUrl: string, newUrl: string): AlbumState {
  if (!oldUrl || oldUrl === newUrl) return state;
  return state.map(page =>
    page.photos.includes(oldUrl)
      ? { ...page, photos: page.photos.map(photo => (photo === oldUrl ? newUrl : photo)) }
      : page
  );
}

// ── añadir un lote nuevo en páginas nuevas al final ──────────────────────────

/**
 * Páginas con foto y páginas en blanco que resultan de pedir `newPages` páginas
 * para `photoCount` fotos. Solo hay blanco en el lote de 1 foto (que necesita
 * 2 páginas para mantener el álbum en pares); con más fotos que páginas no se
 * inventan páginas vacías: devuelve null y el llamante rechaza la petición.
 */
function splitAppendPages(photoCount: number, newPages: number): { photoPages: number; blankPages: number } | null {
  if (photoCount < 1 || newPages < 1) return null;
  if (newPages > Math.max(2, photoCount)) return null;
  const photoPages = Math.min(newPages, photoCount);
  return { photoPages, blankPages: newPages - photoPages };
}

/** ¿`photoCount` fotos tienen reparto exacto en `newPages` páginas nuevas? (regla 1) */
export function canAppendPhotos(
  state: AlbumState,
  photoCount: number,
  newPages: number,
  config: AlbumConfig
): boolean {
  const variant = variantForAllowedSizes(config.allowedPhotosPerPage);
  if (!variant) return false;
  if (state.length + newPages > config.maxPages) return false;
  const split = splitAppendPages(photoCount, newPages);
  if (!split) return false;
  const { photoPages } = split;
  return checkFeasibility(photoCount, photoPages, variant, {
    minPages: 1,
    minPhotos: 1,
    maxPages: config.maxPages - state.length,
  }).feasible;
}

/**
 * Cuántas páginas nuevas se pueden pedir para un lote de `photoCount` fotos.
 *
 * Siempre un número par (los álbumes mantienen las páginas de dos en dos), sin
 * pasar del tope del álbum y sin más páginas que fotos — con la única excepción
 * del lote de una sola foto, que necesita 2 páginas y deja la segunda en
 * blanco. El mínimo sube cuando el lote no cabe en 2 páginas (por ejemplo 30
 * fotos cuadradas necesitan 4). Devuelve null si no hay ningún reparto posible,
 * normalmente porque el álbum ya está en el máximo de páginas.
 */
export function appendPageBounds(
  state: AlbumState,
  photoCount: number,
  config: AlbumConfig
): { min: number; max: number } | null {
  if (photoCount < 1) return null;
  const remaining = config.maxPages - state.length;
  const remainingEven = remaining - (remaining % 2);
  if (remainingEven < 2) return null;

  const maxByPhotos = Math.max(2, photoCount - (photoCount % 2));
  const max = Math.min(maxByPhotos, remainingEven);

  let min = 2;
  while (min <= max && !canAppendPhotos(state, photoCount, min, config)) min += 2;
  if (min > max) return null;
  return { min, max };
}

/**
 * Cuántas páginas nuevas proponer para un lote: las que mantienen la densidad
 * que ya lleva el álbum (fotos por página con foto), redondeadas a par y
 * llevadas al número factible más cercano dentro de `appendPageBounds`.
 *
 * Así 20 fotos sobre un álbum de 100 fotos en 40 páginas proponen 8 páginas,
 * y el mismo lote sobre uno más apretado (100 en 20) propone 4. El usuario
 * puede cambiarlo después; esto solo evita que el selector abra en un número
 * sin relación con el resto del álbum.
 */
export function suggestAppendPages(
  state: AlbumState,
  photoCount: number,
  config: AlbumConfig
): number | null {
  const bounds = appendPageBounds(state, photoCount, config);
  if (!bounds) return null;

  const photoPages = state.filter(p => p.photos.some(ph => ph && ph.trim() !== '')).length;
  const density = photoPages > 0 ? countPhotos(state) / photoPages : 0;
  let target = density > 0 ? Math.round(photoCount / density) : bounds.min;
  target = Math.round(target / 2) * 2;
  target = Math.min(Math.max(target, bounds.min), bounds.max);

  // El número más cercano al objetivo que tenga reparto exacto, primero hacia
  // abajo y luego hacia arriba (la mayoría son factibles; esto salva huecos
  // como 239 fotos horizontales en 40 páginas).
  for (let delta = 0; target - delta >= bounds.min || target + delta <= bounds.max; delta += 2) {
    if (target - delta >= bounds.min && canAppendPhotos(state, photoCount, target - delta, config)) return target - delta;
    if (target + delta <= bounds.max && canAppendPhotos(state, photoCount, target + delta, config)) return target + delta;
  }
  return null;
}

/**
 * Añade `items` al álbum en `newPages` páginas nuevas AL FINAL, repartidas con
 * las mismas reglas de la carga inicial (`distributePhotosAcrossPages`). Las
 * páginas que ya existían no se tocan: ni sus fotos, ni sus recortes, textos,
 * diseños ni variantes.
 *
 * Es la operación de "ya subí y organicé 100 fotos, ahora quiero añadir 20
 * más": el reparto se hace solo sobre el lote nuevo, así que no hay nada que
 * rehacer ni confirmar como en `redistributeAlbum`.
 *
 * Devuelve null, sin tocar nada, si el lote no cabe exactamente en esas
 * páginas o si el álbum superaría su tope de páginas.
 */
export function appendPhotosAsNewPages(
  state: AlbumState,
  items: DistributableItem[],
  newPages: number,
  config: AlbumConfig
): AlbumState | null {
  if (state.length + newPages > config.maxPages) return null;
  const split = splitAppendPages(items.length, newPages);
  if (!split) return null;

  const { photoPages, blankPages } = split;
  const distributed = distributePhotosAcrossPages(items, photoPages, config, {
    minPages: 1,
    minPhotos: 1,
    maxPages: config.maxPages - state.length,
  });
  if (!distributed) return null;

  const blanks = Array.from({ length: blankPages }, () => blankPage());
  return [...cloneState(state), ...distributed, ...blanks];
}

// ── rellenar los huecos de una página de un solo lote ────────────────────────

/**
 * Índices de los slots de la página que están vacíos: sin foto y sin caja de
 * texto, dentro de los que su diseño actual pinta. Es el mismo recuento que
 * usa el editor para dibujar la página (`getRenderSlotCount`): nunca menos
 * slots que fotos reales, para no esconder ninguna.
 */
export function emptySlotIndexes(page: PageState, config: AlbumConfig): number[] {
  const slotCount = Math.max(
    page.variant ?? 0,
    getNextAllowed(page.photos.length, config.allowedPhotosPerPage),
    page.photos.length
  );
  const empty: number[] = [];
  for (let i = 0; i < slotCount; i++) {
    const photo = page.photos[i];
    if ((photo && photo.trim() !== '') || page.texts[i] !== undefined) continue;
    empty.push(i);
  }
  return empty;
}

export interface FillResult {
  state: AlbumState;
  /** Cuántas fotos entraron en la página. */
  filled: number;
  /** Las que no cabían: el diseño tenía menos huecos que fotos traía el lote. */
  leftover: DistributableItem[];
}

/**
 * Coloca `items` en los huecos vacíos de la página, en orden, de un solo
 * golpe. Un diseño de 6 con 3 huecos recibe 3 fotos; si el lote trae más, las
 * sobrantes se devuelven en `leftover` para que quien llame decida (avisar,
 * mandarlas a páginas nuevas…): nunca se descartan en silencio ni se fuerza
 * un diseño mayor (R3: el layout no se toca).
 *
 * Las fotos, recortes y textos que ya estaban se quedan donde estaban.
 */
export function fillEmptySlots(
  state: AlbumState,
  pageIndex: number,
  items: DistributableItem[],
  config: AlbumConfig
): FillResult {
  const page = state[pageIndex];
  if (!page || items.length === 0) return { state, filled: 0, leftover: [...items] };

  const empty = emptySlotIndexes(page, config);
  const toPlace = items.slice(0, empty.length);
  if (toPlace.length === 0) return { state, filled: 0, leftover: [...items] };

  const next = cloneState(state);
  const target = next[pageIndex];
  toPlace.forEach((item, i) => {
    const slot = empty[i];
    while (target.photos.length <= slot) target.photos.push('');
    while (target.signatures.length <= slot) target.signatures.push('');
    target.photos[slot] = item.photo;
    target.signatures[slot] = item.signature;
  });

  return { state: next, filled: toPlace.length, leftover: items.slice(toPlace.length) };
}
