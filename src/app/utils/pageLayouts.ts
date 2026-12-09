// ============================================================================
// Page Layouts
// ============================================================================
// Única fuente de verdad para la maquetación de las páginas internas del álbum.
//
// Antes esta lógica estaba copiada en PhotoOrganizer (editor), OwnerDashboard
// (render del PDF de impresión) y OrderDetailsModal (vista del pedido), y las
// copias habían divergido: la de impresión ignoraba `layout === 'row'` en las
// páginas de 3 fotos, así que un álbum vertical que el cliente aprobaba en fila
// se imprimía en columna.
//
// La geometría sale de los pliegos de "Páginas Internas" (Cuadrado 20x20 y
// 30x30, Horizontal, Vertical). Cada slot lleva su rectángulo explícito en % de
// la página, con origen arriba-izquierda: los pliegos no usan una cuadrícula
// uniforme, sino márgenes y proporciones distintos en cada layout (17,3 % a los
// lados en las dos apiladas del cuadrado, 13,2 % en el 2x2 horizontal, 3,2 % en
// el 3x3).
//
// Un mismo número de fotos puede tener varias páginas distintas en el pliego
// —con 1 foto hay hasta cuatro—, así que cada combinación de formato y conteo
// es una LISTA de variantes. La primera es la que se aplica por defecto.
//
// Los dos tamaños cuadrados comparten exactamente los mismos layouts, por eso
// aquí solo hay tres formatos.
//
// Noviembre de 2026: los pliegos se rehicieron con páginas nuevas junto a las
// que ya había (12 en cuadrado y en horizontal, 11 en vertical):
//   - 2 fotos, "Foto sobre fondo" (cuadrado y vertical): una foto a sangre de
//     fondo y otra encima con un 10 % de margen a los lados. Los marcos se
//     solapan; el orden de lectura es también el de pintado, así que la foto
//     de fondo va primero y la de encima queda por arriba.
//   - 3 fotos, "Dos arriba, una abajo" y "Una arriba, dos abajo" (los tres
//     formatos).
//   - 9 fotos en 3×3 para horizontal y vertical, que antes llegaban a 6.
// Las páginas que ya existían salen en los pliegos nuevos con derivas de
// ±0,2 % propias de Canva y se dejan como estaban, para no mover los álbumes
// ya aprobados. En las nuevas, la deriva se corrige para que el bloque quede
// centrado (el 3×3 horizontal venía 0,6 % alto).
// ============================================================================

export type AlbumFormat = 'square' | 'horizontal' | 'vertical';

/**
 * Identificador de la variante elegida para una página.
 *
 * Los álbumes anteriores guardaban 'grid' | 'row' | 'column'. 'row' y 'column'
 * siguen siendo los ids de las dos variantes de las páginas de 2 fotos, y
 * cualquier valor desconocido —'grid' incluido— cae en la variante por defecto,
 * así que los pedidos ya cursados se siguen viendo igual.
 */
export type PageVariantId = string;

/** Marco de una foto, en % del ancho y del alto de la página. */
export interface SlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Una de las páginas que el pliego define para un número de fotos dado. */
export interface PageVariant {
  id: PageVariantId;
  /** Cómo se llama en el selector del editor. */
  label: string;
  slots: SlotRect[];
  /**
   * Página de una sola foto que se encaja con un margen fijo en cm: la foto,
   * con la proporción `photoAspect` (ancho/alto real), se centra en la hoja y
   * su lado largo queda a `marginCm` de los bordes. Como el margen es en cm y
   * no en %, los marcos se calculan con la medida real de cada tamaño
   * (`getPageVariants`); `slots` es solo un valor de reserva.
   */
  fit?: { photoAspect: number; marginCm: number };
}

/**
 * Medida final de las páginas internas, en cm (ancho × alto).
 *
 * Diciembre de 2026: el taller pidió las páginas internas 1 cm más pequeñas
 * que el álbum en cada lado. Hasta entonces el PDF del interior salía con la
 * medida de la carátula (20x20, 30x30, 21x28 y 28x21).
 */
export const INNER_PAGE_SIZE_CM = {
  square20: { wCm: 19, hCm: 19 },
  square30: { wCm: 29, hCm: 29 },
  horizontal: { wCm: 27, hCm: 20 },
  vertical: { wCm: 20, hCm: 27 },
} as const;

/** Proporción ancho/alto de la página de cada formato (sale de la medida del interior). */
export const PAGE_ASPECT_RATIO: Record<AlbumFormat, number> = {
  square: 1,
  horizontal: INNER_PAGE_SIZE_CM.horizontal.wCm / INNER_PAGE_SIZE_CM.horizontal.hCm,
  vertical: INNER_PAGE_SIZE_CM.vertical.wCm / INNER_PAGE_SIZE_CM.vertical.hCm,
};

/**
 * Fotos por página que admite cada pliego.
 *
 * El pliego vertical original solo definía 1, 2, 3 y 6; la página de 4 llegó
 * después en un pliego aparte (septiembre de 2026), y la de 9 en horizontal y
 * vertical con los pliegos de noviembre de 2026. Esas dos quedan con dos
 * tamaños por encima de 4 (6 y 9); pageDistribution.ts los trata en general.
 */
export const ALLOWED_PHOTOS_PER_PAGE: Record<AlbumFormat, number[]> = {
  square: [1, 2, 3, 4, 9],
  horizontal: [1, 2, 3, 4, 6, 9],
  vertical: [1, 2, 3, 4, 6, 9],
};

const FULL_BLEED: SlotRect[] = [{ x: 0, y: 0, w: 100, h: 100 }];

/** Las páginas de los pliegos, agrupadas por formato y número de fotos. */
const PAGE_SLOTS: Record<AlbumFormat, Record<number, PageVariant[]>> = {
  square: {
    1: [
      // Margen del 5 % (1 cm en 20x20, 1,5 cm en 30x30).
      { id: 'margin', label: 'Con borde', slots: [{ x: 5.03, y: 5.03, w: 89.93, h: 89.93 }] },
      { id: 'bleed', label: 'Sin bordes', slots: FULL_BLEED },
      // Diciembre de 2026: la vertical y la horizontal dejan de ir a sangre y
      // quedan a 1 cm de los bordes, con la proporción del pliego (0,70).
      { id: 'portrait', label: 'Vertical', slots: [{ x: 15.02, y: 0, w: 69.97, h: 100 }], fit: { photoAspect: 0.7, marginCm: 1 } },
      { id: 'landscape', label: 'Horizontal', slots: [{ x: 0, y: 15.02, w: 100, h: 69.97 }], fit: { photoAspect: 1 / 0.7, marginCm: 1 } },
    ],
    2: [
      { id: 'row', label: 'Lado a lado', slots: [
        { x: 3.78, y: 17.34, w: 45.7, h: 65.32 },
        { x: 50.51, y: 17.34, w: 45.7, h: 65.32 },
      ] },
      { id: 'column', label: 'Arriba y abajo', slots: [
        { x: 17.34, y: 3.78, w: 65.32, h: 45.7 },
        { x: 17.34, y: 50.51, w: 65.32, h: 45.7 },
      ] },
      { id: 'overlay', label: 'Foto sobre fondo', slots: [
        { x: 0, y: 0, w: 100, h: 100 },
        { x: 10, y: 15.02, w: 80, h: 69.97 },
      ] },
    ],
    3: [
      { id: 'row', label: 'Fila de tres', slots: [
        { x: 0.87, y: 28.74, w: 31.83, h: 42.52 },
        { x: 34.09, y: 28.74, w: 31.83, h: 42.52 },
        { x: 67.31, y: 28.74, w: 31.83, h: 42.52 },
      ] },
      // El pliego trae un quinto marco casi idéntico al de arriba a la
      // izquierda (resto de dibujo); se descarta.
      { id: 'twoTop', label: 'Dos arriba, una abajo', slots: [
        { x: 10, y: 3.78, w: 37.81, h: 45.7 },
        { x: 52.19, y: 3.78, w: 37.81, h: 45.7 },
        { x: 10, y: 52.35, w: 80, h: 43.86 },
      ] },
      { id: 'twoBottom', label: 'Una arriba, dos abajo', slots: [
        { x: 10, y: 3.78, w: 80, h: 43.86 },
        { x: 10, y: 50.51, w: 37.81, h: 45.7 },
        { x: 52.19, y: 50.51, w: 37.81, h: 45.7 },
      ] },
    ],
    4: [
      { id: 'row', label: 'Cuadrícula 2×2', slots: [
        { x: 3.53, y: 3.75, w: 45.53, h: 45.53 },
        { x: 50.94, y: 3.75, w: 45.53, h: 45.53 },
        { x: 3.53, y: 50.72, w: 45.53, h: 45.53 },
        { x: 50.94, y: 50.72, w: 45.53, h: 45.53 },
      ] },
    ],
    9: [
      { id: 'row', label: 'Cuadrícula 3×3', slots: [
        { x: 3.23, y: 3.14, w: 30.17, h: 30.17 },
        { x: 34.92, y: 3.14, w: 30.17, h: 30.17 },
        { x: 66.6, y: 3.14, w: 30.17, h: 30.17 },
        { x: 3.23, y: 34.92, w: 30.17, h: 30.17 },
        { x: 34.92, y: 34.92, w: 30.17, h: 30.17 },
        { x: 66.6, y: 34.92, w: 30.17, h: 30.17 },
        { x: 3.23, y: 66.69, w: 30.17, h: 30.17 },
        { x: 34.92, y: 66.69, w: 30.17, h: 30.17 },
        { x: 66.6, y: 66.69, w: 30.17, h: 30.17 },
      ] },
    ],
  },
  horizontal: {
    1: [
      { id: 'margin', label: 'Con borde', slots: [{ x: 5.53, y: 7.09, w: 88.94, h: 85.83 }] },
      { id: 'bleed', label: 'Sin bordes', slots: FULL_BLEED },
      // Panorámica y vertical a 1 cm de los bordes (antes a sangre), con la
      // proporción del pliego: 2,03 y 0,67.
      { id: 'panorama', label: 'Panorámica', slots: [{ x: 0, y: 17.23, w: 100, h: 65.54 }], fit: { photoAspect: 2.03, marginCm: 1 } },
      { id: 'portrait', label: 'Vertical', slots: [{ x: 24.85, y: 0, w: 50.3, h: 100 }], fit: { photoAspect: 0.67, marginCm: 1 } },
    ],
    2: [
      { id: 'row', label: 'Lado a lado', slots: [
        { x: 4.54, y: 5.8, w: 44.5, h: 88.41 },
        { x: 50.96, y: 5.8, w: 44.5, h: 88.41 },
      ] },
      { id: 'column', label: 'Arriba y abajo', slots: [
        { x: 17.15, y: 4.87, w: 65.71, h: 43.06 },
        { x: 17.15, y: 52.07, w: 65.71, h: 43.06 },
      ] },
    ],
    3: [
      { id: 'row', label: 'Fila de tres', slots: [
        { x: 10.75, y: 27.46, w: 25.47, h: 45.08 },
        { x: 37.27, y: 27.46, w: 25.47, h: 45.08 },
        { x: 63.78, y: 27.46, w: 25.47, h: 45.08 },
      ] },
      // Misma familia que el 2×2: marcos de 36,13 × 42,89 y la ancha de 73,58.
      { id: 'twoTop', label: 'Dos arriba, una abajo', slots: [
        { x: 13.21, y: 5.73, w: 36.13, h: 42.89 },
        { x: 50.66, y: 5.73, w: 36.13, h: 42.89 },
        { x: 13.21, y: 51.21, w: 73.58, h: 43.06 },
      ] },
      { id: 'twoBottom', label: 'Una arriba, dos abajo', slots: [
        { x: 13.21, y: 5.73, w: 73.58, h: 43.06 },
        { x: 13.21, y: 51.38, w: 36.13, h: 42.89 },
        { x: 50.66, y: 51.38, w: 36.13, h: 42.89 },
      ] },
    ],
    4: [
      { id: 'row', label: 'Cuadrícula 2×2', slots: [
        { x: 13.23, y: 6.43, w: 36.09, h: 42.89 },
        { x: 50.68, y: 6.43, w: 36.09, h: 42.89 },
        { x: 13.23, y: 50.68, w: 36.09, h: 42.89 },
        { x: 50.68, y: 50.68, w: 36.09, h: 42.89 },
      ] },
    ],
    6: [
      // Slots cuadrados exactos aunque la página no lo sea.
      { id: 'row', label: 'Cuadrícula 3×2', slots: [
        { x: 2.65, y: 7.9, w: 30.36, h: 40.45 },
        { x: 34.82, y: 7.9, w: 30.36, h: 40.45 },
        { x: 66.99, y: 7.9, w: 30.36, h: 40.45 },
        { x: 2.65, y: 51.65, w: 30.36, h: 40.45 },
        { x: 34.82, y: 51.65, w: 30.36, h: 40.45 },
        { x: 66.99, y: 51.65, w: 30.36, h: 40.45 },
      ] },
    ],
    9: [
      // Slots cuadrados, como en el 3×2. El pliego los trae 0,6 % altos.
      { id: 'row', label: 'Cuadrícula 3×3', slots: [
        { x: 14.92, y: 3.18, w: 22.63, h: 30.15 },
        { x: 38.69, y: 3.18, w: 22.63, h: 30.15 },
        { x: 62.45, y: 3.18, w: 22.63, h: 30.15 },
        { x: 14.92, y: 34.93, w: 22.63, h: 30.15 },
        { x: 38.69, y: 34.93, w: 22.63, h: 30.15 },
        { x: 62.45, y: 34.93, w: 22.63, h: 30.15 },
        { x: 14.92, y: 66.68, w: 22.63, h: 30.15 },
        { x: 38.69, y: 66.68, w: 22.63, h: 30.15 },
        { x: 62.45, y: 66.68, w: 22.63, h: 30.15 },
      ] },
    ],
  },
  vertical: {
    1: [
      { id: 'margin', label: 'Con borde', slots: [{ x: 7.2, y: 5.33, w: 85.61, h: 89.34 }] },
      { id: 'bleed', label: 'Sin bordes', slots: FULL_BLEED },
      // A 1 cm de los bordes (antes a sangre), con la proporción del pliego: 1,17.
      { id: 'landscape', label: 'Horizontal', slots: [{ x: 0, y: 17.85, w: 100, h: 64.3 }], fit: { photoAspect: 1.17, marginCm: 1 } },
    ],
    2: [
      // El pliego vertical no trae las dos lado a lado.
      { id: 'row', label: 'Arriba y abajo', slots: [
        { x: 14.52, y: 9.16, w: 70.96, h: 39.17 },
        { x: 14.52, y: 51.67, w: 70.96, h: 39.17 },
      ] },
      { id: 'overlay', label: 'Foto sobre fondo', slots: [
        { x: 0, y: 0, w: 100, h: 100 },
        { x: 10, y: 17.86, w: 80, h: 64.29 },
      ] },
    ],
    3: [
      { id: 'row', label: 'Fila de tres', slots: [
        { x: 3.82, y: 34.46, w: 30.29, h: 31.07 },
        { x: 34.86, y: 34.46, w: 30.29, h: 31.07 },
        { x: 65.89, y: 34.46, w: 30.29, h: 31.07 },
      ] },
      { id: 'twoTop', label: 'Dos arriba, una abajo', slots: [
        { x: 10, y: 8.21, w: 39.52, h: 40.54 },
        { x: 50.48, y: 8.21, w: 39.52, h: 40.54 },
        { x: 10, y: 52.61, w: 80, h: 39.17 },
      ] },
      { id: 'twoBottom', label: 'Una arriba, dos abajo', slots: [
        { x: 10, y: 8.21, w: 80, h: 39.17 },
        { x: 10, y: 51.24, w: 39.52, h: 40.54 },
        { x: 50.48, y: 51.24, w: 39.52, h: 40.54 },
      ] },
    ],
    4: [
      // Pliego aparte, posterior al original. Slots verticales de proporción
      // 0,745 —la misma familia que el 3 y el 6—, calle de 5,6 % en ambos ejes
      // y márgenes de 7,1 % a los lados y 6,8 % arriba y abajo.
      { id: 'row', label: 'Cuadrícula 2×2', slots: [
        { x: 7.07, y: 6.8, w: 40.1, h: 40.39 },
        { x: 52.83, y: 6.8, w: 40.1, h: 40.39 },
        { x: 7.07, y: 52.82, w: 40.1, h: 40.39 },
        { x: 52.83, y: 52.82, w: 40.1, h: 40.39 },
      ] },
    ],
    6: [
      { id: 'row', label: 'Cuadrícula 3×2', slots: [
        { x: 3.82, y: 16.74, w: 30.29, h: 31.07 },
        { x: 34.86, y: 16.74, w: 30.29, h: 31.07 },
        { x: 65.89, y: 16.74, w: 30.29, h: 31.07 },
        { x: 3.82, y: 52.19, w: 30.29, h: 31.07 },
        { x: 34.86, y: 52.19, w: 30.29, h: 31.07 },
        { x: 65.89, y: 52.19, w: 30.29, h: 31.07 },
      ] },
    ],
    9: [
      // Slots cuadrados. El pliego los trae 0,06 % a la izquierda.
      { id: 'row', label: 'Cuadrícula 3×3', slots: [
        { x: 3.26, y: 14.85, w: 30.15, h: 22.63 },
        { x: 34.93, y: 14.85, w: 30.15, h: 22.63 },
        { x: 66.59, y: 14.85, w: 30.15, h: 22.63 },
        { x: 3.26, y: 38.68, w: 30.15, h: 22.63 },
        { x: 34.93, y: 38.68, w: 30.15, h: 22.63 },
        { x: 66.59, y: 38.68, w: 30.15, h: 22.63 },
        { x: 3.26, y: 62.51, w: 30.15, h: 22.63 },
        { x: 34.93, y: 62.51, w: 30.15, h: 22.63 },
        { x: 66.59, y: 62.51, w: 30.15, h: 22.63 },
      ] },
    ],
  },
};

/**
 * El tamaño llega como la cadena de `customization.size` ("Cuadrado 20x20 cm",
 * "Horizontal 21x28 cm", "Vertical 28x21 cm"). Cuando no dice orientación se
 * asume cuadrado, que es la proporción con la que se dibuja la página en ese
 * mismo caso (aspectRatio 1/1).
 */
export function getAlbumFormat(size?: string | null): AlbumFormat {
  const s = size || '';
  if (s.includes('Horizontal')) return 'horizontal';
  if (s.includes('Vertical')) return 'vertical';
  return 'square';
}

export function getPageAspectRatio(size?: string | null): number {
  return PAGE_ASPECT_RATIO[getAlbumFormat(size)];
}

/** Proporción de la página lista para `style.aspectRatio` ("27 / 20", "1 / 1"…). */
export function getPageAspectRatioCss(size?: string | null): string {
  const { wCm, hCm } = getInnerPageSizeCm(size);
  return `${wCm} / ${hCm}`;
}

/** Medida en cm con la que se imprime cada página interna del álbum. */
export function getInnerPageSizeCm(size?: string | null): { wCm: number; hCm: number } {
  const format = getAlbumFormat(size);
  if (format === 'square') {
    return (size || '').includes('30x30') ? INNER_PAGE_SIZE_CM.square30 : INNER_PAGE_SIZE_CM.square20;
  }
  return INNER_PAGE_SIZE_CM[format];
}

/**
 * Proporción ancho/alto REAL de un marco (no en % de la página): un marco al
 * 100 % de ancho en una página horizontal 4:3 es más ancho que alto aunque sus
 * porcentajes coincidan.
 */
export function getSlotAspect(rect: SlotRect, size?: string | null): number {
  if (!rect || rect.h <= 0) return 1;
  return (rect.w * getPageAspectRatio(size)) / rect.h;
}

export function getAllowedPhotosPerPage(size?: string | null): number[] {
  return ALLOWED_PHOTOS_PER_PAGE[getAlbumFormat(size)];
}

/** Primer conteo permitido que cabe `count` fotos, o el máximo del formato. */
export function getClosestAllowed(count: number, size?: string | null): number {
  const allowed = getAllowedPhotosPerPage(size);
  return allowed.find(opt => opt >= count) ?? allowed[allowed.length - 1];
}

/**
 * Las páginas que el pliego define para ese número de fotos, en orden: la
 * primera es la que se aplica si la página no tiene variante elegida.
 *
 * Vacío para los conteos que el pliego no define (una página de 5 fotos que
 * venga de datos antiguos): esos no ofrecen nada que elegir.
 */
export function getPageVariants(count: number, size?: string | null): PageVariant[] {
  const variants = PAGE_SLOTS[getAlbumFormat(size)][count] ?? [];
  if (!variants.some(v => v.fit)) return variants;
  const page = getInnerPageSizeCm(size);
  return variants.map(v => (v.fit ? { ...v, slots: [fitSlotWithMargin(page, v.fit)] } : v));
}

/** Marco centrado con la proporción `photoAspect` y su lado largo a `marginCm` de los bordes. */
function fitSlotWithMargin(
  { wCm, hCm }: { wCm: number; hCm: number },
  { photoAspect, marginCm }: { photoAspect: number; marginCm: number },
): SlotRect {
  const availW = wCm - 2 * marginCm;
  const availH = hCm - 2 * marginCm;
  const fitsByHeight = availW / availH > photoAspect;
  const w = fitsByHeight ? availH * photoAspect : availW;
  const h = fitsByHeight ? availH : availW / photoAspect;
  return {
    x: (((wCm - w) / 2) / wCm) * 100,
    y: (((hCm - h) / 2) / hCm) * 100,
    w: (w / wCm) * 100,
    h: (h / hCm) * 100,
  };
}

/** Qué variante está aplicada de verdad, resolviendo valores viejos o vacíos. */
export function getSelectedVariantId(
  count: number,
  layout?: PageVariantId | null,
  size?: string | null,
): PageVariantId | null {
  const variants = getPageVariants(count, size);
  if (variants.length === 0) return null;
  return variants.find(v => v.id === layout)?.id ?? variants[0].id;
}

/**
 * Cuadrícula de reserva para conteos que el pliego no define. Solo la alcanzan
 * datos antiguos con conteos que hoy no se pueden crear (p. ej. una página de
 * 5 fotos del reparto "a ojo" anterior): mantiene el reparto uniforme de margen
 * 4 % y calle 2 % que se usaba antes, para que esos álbumes se sigan viendo
 * como se aprobaron.
 */
function fallbackSlots(count: number, format: AlbumFormat): SlotRect[] {
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  const rows = Math.ceil(count / cols);
  const ar = PAGE_ASPECT_RATIO[format];
  // El `p-[4%]` original resolvía contra el ancho también en vertical.
  const padX = 4, gapX = 2;
  const padY = 4 * ar, gapY = 2 * ar;
  const w = (100 - 2 * padX - gapX * (cols - 1)) / cols;
  const h = (100 - 2 * padY - gapY * (rows - 1)) / rows;
  const out: SlotRect[] = [];
  for (let i = 0; i < count; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    out.push({ x: padX + c * (w + gapX), y: padY + r * (h + gapY), w, h });
  }
  return out;
}

/**
 * Marcos de las `count` fotos de una página, en % de la página.
 *
 * El índice de cada marco es el índice de la foto, en orden de lectura.
 */
export function getPageSlots(
  count: number,
  layout?: PageVariantId | null,
  size?: string | null,
): SlotRect[] {
  const variants = getPageVariants(count, size);
  if (variants.length === 0) return fallbackSlots(count, getAlbumFormat(size));
  return (variants.find(v => v.id === layout) ?? variants[0]).slots;
}
