// ============================================================================
// Album Spine
// ============================================================================
// Geometría del lomo de las carátulas de Papel (Tela no lleva lomo). La usan
// el preview (CoverPreview.tsx), el PDF de impresión (OwnerDashboard.tsx) y el
// cálculo de caracteres del lomo (coverTextLimits.ts), para que los tres
// dibujen el mismo lomo.
// ============================================================================

import { ALBUM_BASE_PAGES } from './albumPricing';

/**
 * Ecuación del taller para el grosor del lomo:
 *   lomo (cm) = 0,014 × número de hojas + 0,5
 * Una hoja va impresa por las dos caras, así que son 2 páginas del álbum:
 *   40 páginas → 0,78 cm · 80 páginas → 1,06 cm · 160 páginas → 1,62 cm
 */
export const SPINE_CM_PER_SHEET = 0.014;
export const SPINE_BASE_CM = 0.5;
export const PAGES_PER_SHEET = 2;

/**
 * El texto del lomo arranca a 1,5 cm del borde superior en todos los tamaños
 * (carátula de referencia del taller, hecha en Canva).
 */
export const SPINE_TEXT_TOP_CM = 1.5;

/** Fuente del texto del lomo: 11pt (= 0.3881 cm), igual en todos los grosores. */
export const SPINE_FONT_CM = 0.3881;

/**
 * Tipografía del lomo: Open Sans Bold, sin espaciado extra entre letras, como
 * la carátula de referencia. Open Sans se carga en index.html; para el PDF hay
 * que incrustarla en la captura (fontEmbedCSS), si no sale la de respaldo.
 */
export const SPINE_FONT_FAMILY = "'Open Sans', sans-serif";
export const SPINE_FONT_WEIGHT = 700;

/**
 * Ancho del lomo en cm para un álbum de `pageCount` páginas, sin mínimo ni
 * máximo. Una página impar ocupa su propia hoja. Sin páginas todavía
 * (personalización, antes de organizar las fotos) se usan las 40 base.
 */
export function getSpineWidthCm(pageCount?: number | null): number {
  const pages = pageCount && pageCount > 0 ? pageCount : ALBUM_BASE_PAGES;
  const sheets = Math.ceil(pages / PAGES_PER_SHEET);
  // Redondeo a la milésima solo para quitar el ruido de coma flotante.
  return Math.round((sheets * SPINE_CM_PER_SHEET + SPINE_BASE_CM) * 1000) / 1000;
}
