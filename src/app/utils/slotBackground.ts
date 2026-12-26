// ============================================================================
// FONDO VISIBLE EN LOS MARCOS DE UN PEDIDO
// ============================================================================
// Un marco deja ver el fondo cuando está vacío o cuando el encuadre guardado no
// lo cubre (zoom alejado, foto corrida hacia un lado o girada). Puede ser a
// propósito o un error, así que aquí solo se detecta: decide una persona.
//
// Usa la misma matemática que ImageCropper y que el PDF (`getCoverDimensions`).
// Lo único que el pedido no guarda es la proporción de cada foto; en la mayoría
// de los marcos no hace falta (foto centrada, o zoom menor que 1) y los demás
// quedan en `pending` para medir solo esas fotos.
// ============================================================================

import { getCoverDimensions } from './cropMath';
import { getAlbumPageSlots, type PhotoCrop } from './albumPageData';
import { describePhotoLocations, getOrderPhotoKind } from './photoHealth';
import { getAlbumFormat } from './pageLayouts';
import { getCalendarMonths, getCalendarSlotPhoto, getPhotoBoxes, normalizeCalendarType } from '../components/calendar/CalendarTemplate';

/** 0,5 % del lado corto del marco: menos que eso es redondeo del recorte guardado. */
const TOLERANCE = 0.005;

type Crop = Partial<PhotoCrop> | null | undefined;

export interface SlotFinding {
  /** Página del álbum o mes del calendario (0-based); -1 para la portada. */
  pageIndex: number;
  slotIndex: number;
  kind: 'gap' | 'empty';
}

export interface PendingSlot {
  pageIndex: number;
  slotIndex: number;
  url: string;
  crop: Crop;
  /** Proporciones del marco a comprobar (la portada 20x20 se imprime más angosta). */
  aspects: number[];
}

export interface SlotInspection {
  findings: SlotFinding[];
  pending: PendingSlot[];
}

/** Franja de fondo que queda en cada eje de la foto, relativa al lado corto del marco. */
function axisGaps(crop: Crop, frameAspect: number, Rw: number, Rh: number): { x: number; y: number } {
  const { x = 50, y = 50, zoom = 1, rotation = 0 } = crop || {};
  const theta = (-rotation * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  let gapX = 0;
  let gapY = 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      // Esquina del marco (alto 1) vista desde la foto sin girar, a zoom real.
      const cx = (sx * frameAspect) / 2;
      const cy = sy / 2;
      const px = cx * cos - cy * sin;
      const py = cx * sin + cy * cos;
      gapX = Math.max(gapX, -px - (x / 100) * Rw * zoom, px - (1 - x / 100) * Rw * zoom);
      gapY = Math.max(gapY, -py - (y / 100) * Rh * zoom, py - (1 - y / 100) * Rh * zoom);
    }
  }
  const side = Math.min(frameAspect, 1);
  return { x: gapX / side, y: gapY / side };
}

/** ¿La foto deja ver el fondo del marco? Con la proporción de la foto ya conocida. */
export function cropShowsBackground(crop: Crop, frameAspect: number, imageAspect: number): boolean {
  const { Rw, Rh } = getCoverDimensions(frameAspect, 1, imageAspect, 1);
  const gap = axisGaps(crop, frameAspect, Rw, Rh);
  return Math.max(gap.x, gap.y) > TOLERANCE;
}

/**
 * Lo mismo sin conocer la foto; `null` = depende de su proporción.
 * A zoom 1 la foto siempre calza justa en un eje y sobra (o calza) en el otro.
 */
export function cropShowsBackgroundForAnyPhoto(crop: Crop, frameAspect: number): boolean | null {
  const gap = axisGaps(crop, frameAspect, frameAspect, 1);
  if (gap.x <= TOLERANCE && gap.y <= TOLERANCE) return false;
  if (gap.x > TOLERANCE && gap.y > TOLERANCE) return true;
  return null;
}

// Hueco de la foto en cada portada de papel, como fracción [ancho, alto] del
// panel. Son las medidas de CoverPreview: si cambian allí, cambian aquí.
const FULL: [number, number] = [1, 1];
const COVER_PHOTO_BOX: Record<string, Record<number, [number, number]>> = {
  vertical: { 1: [1, 0.7643], 2: [1, 0.8321], 3: FULL, 4: [1, 0.7143] },
  horizontal: { 1: [0.8572, 0.7524], 2: [0.8572, 0.7524], 3: FULL, 4: [0.8786, 0.781], 5: FULL },
  '20x20': { 1: [0.9, 0.735], 2: [0.89, 0.775], 3: [0.9, 0.87], 4: [0.9, 0.85], 5: FULL },
  '30x30': { 1: [0.8666, 0.7166], 2: [0.8666, 0.7833], 3: [0.8666, 0.88], 4: [0.8666, 0.8], 5: FULL },
};

/** Proporciones del hueco de la foto de portada: en pantalla y, si cambia, en el PDF. */
export function getCoverPhotoAspects(size: string | null | undefined, layout: number): number[] {
  const format = getAlbumFormat(size);
  const key = format === 'square' ? (String(size || '').includes('30x30') ? '30x30' : '20x20') : format;
  const box = COVER_PHOTO_BOX[key]?.[layout];
  if (!box) return [];
  const [w, h] = box;
  const panel = format === 'vertical' ? 21 / 28 : format === 'horizontal' ? 28 / 21 : 1;
  const aspects = [(w / h) * panel];
  if (key === '20x20') {
    // El panel impreso mide 19x20; el diseño 1 compensa sus márgenes laterales.
    const printW = layout === 1 ? 1 - 0.1 * (20 / 19) : w;
    aspects.push((printW / h) * (19 / 20));
  }
  return aspects;
}

/** Revisa todos los marcos de un pedido sin descargar nada. */
export function inspectOrderSlots(order: any): SlotInspection {
  const findings: SlotFinding[] = [];
  const pending: PendingSlot[] = [];
  if (!order || order.productType === 'custom-album') return { findings, pending };

  const check = (pageIndex: number, slotIndex: number, url: string, crop: Crop, aspects: number[]) => {
    const results = aspects.map(a => cropShowsBackgroundForAnyPhoto(crop, a));
    if (results.includes(true)) findings.push({ pageIndex, slotIndex, kind: 'gap' });
    else if (results.includes(null)) pending.push({ pageIndex, slotIndex, url, crop, aspects });
  };

  if (getOrderPhotoKind(order) === 'calendar') {
    const type = normalizeCalendarType(order.customization?.type);
    const imagesPerMonth = order.customization?.imagesPerMonth === 4 ? 4 : 1;
    const boxes = getPhotoBoxes(type, imagesPerMonth);
    for (let position = 0; position < 12; position++) {
      boxes.forEach((box, slot) => {
        const { src, crop } = getCalendarSlotPhoto(order, position, slot, imagesPerMonth);
        if (!src) findings.push({ pageIndex: position, slotIndex: slot, kind: 'empty' });
        else check(position, slot, src, crop, [box.w / box.h]);
      });
    }
    return { findings, pending };
  }

  const size = order.customization?.size || '';
  const isTela = order.customization?.coverType === 'Tela' || order.customization?.material === 'Tela';
  // La portada de tela no lleva foto: su fondo siempre se ve.
  if (order.coverData && !isTela) {
    const image = order.coverData.image;
    if (typeof image !== 'string' || !image || image === 'uploaded' || image.includes('justwhite')) {
      findings.push({ pageIndex: -1, slotIndex: 0, kind: 'empty' });
    } else {
      check(-1, 0, image, order.coverData.crop, getCoverPhotoAspects(size, Number(order.coverData.layout) || 1));
    }
  }
  (order.pages || []).forEach((_page: any, pageIndex: number) => {
    getAlbumPageSlots(order, pageIndex, size).forEach((slot, slotIndex) => {
      if (slot.photo) check(pageIndex, slotIndex, slot.photo, slot.crop, [slot.aspect]);
      else if (!String(slot.text?.text || '').trim()) findings.push({ pageIndex, slotIndex, kind: 'empty' });
    });
  });
  return { findings, pending };
}

/** Resuelve los marcos que dependían de la proporción de la foto. */
export async function resolvePendingSlots(
  pending: PendingSlot[],
  measure: (url: string) => Promise<number | null>,
): Promise<{ findings: SlotFinding[]; unknown: number }> {
  const results = await Promise.all(pending.map(async p => {
    const aspect = await measure(p.url);
    return aspect === null ? null : p.aspects.some(a => cropShowsBackground(p.crop, a, aspect));
  }));
  return {
    findings: pending
      .filter((_, i) => results[i])
      .map(({ pageIndex, slotIndex }) => ({ pageIndex, slotIndex, kind: 'gap' as const })),
    unknown: results.filter(r => r === null).length,
  };
}

/** "2 fotos no llenan su marco: las páginas 3 y 8" / "1 marco vacío: la portada". */
export function describeSlotFindings(findings: SlotFinding[], order: any): string[] {
  const isCalendar = getOrderPhotoKind(order) === 'calendar';
  const where = (list: SlotFinding[]) => {
    if (!isCalendar) return describePhotoLocations(list.map(f => ({ ...f, url: '' })), 'album');
    const months = getCalendarMonths(order.customization?.startMonth || 1, order.customization?.year || new Date().getFullYear());
    return Array.from(new Set(list.map(f => f.pageIndex))).sort((a, b) => a - b).map(i => months[i].name).join(', ');
  };
  const gaps = findings.filter(f => f.kind === 'gap');
  const empty = findings.filter(f => f.kind === 'empty');
  const lines: string[] = [];
  if (gaps.length) lines.push(`${gaps.length} ${gaps.length === 1 ? 'foto no llena' : 'fotos no llenan'} su marco: ${where(gaps)}`);
  if (empty.length) lines.push(`${empty.length} ${empty.length === 1 ? 'marco vacío' : 'marcos vacíos'}: ${where(empty)}`);
  return lines;
}
