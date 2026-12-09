import { describe, it, expect } from 'vitest';
import {
  PAGE_ASPECT_RATIO,
  getAlbumFormat,
  getAllowedPhotosPerPage,
  getClosestAllowed,
  getPageSlots,
  getPageVariants,
  getSelectedVariantId,
  getInnerPageSizeCm,
  getPageAspectRatioCss,
  type SlotRect,
} from './pageLayouts';

const SQUARE_20 = 'Cuadrado 20x20 cm';
const SQUARE_30 = 'Cuadrado 30x30 cm';
const HORIZONTAL = 'Horizontal 21x28 cm';
const VERTICAL = 'Vertical 28x21 cm';

/**
 * Proporción del slot en el pliego de Canva del que salen los %: los
 * rectangulares se diseñaron a 4:3 / 3:4. La página impresa (20x27 / 27x20)
 * es un 1,25 % más alargada, y las fotos se recortan a su marco real.
 */
const PLIEGO_RATIO = { square: 1, horizontal: 4 / 3, vertical: 3 / 4 } as const;
const slotRatio = (s: SlotRect, size: string) =>
  (s.w / s.h) * PLIEGO_RATIO[getAlbumFormat(size)];

const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;

describe('medida de las páginas internas', () => {
  it('va 1 cm más pequeña que el álbum en cada lado', () => {
    expect(getInnerPageSizeCm(SQUARE_20)).toEqual({ wCm: 19, hCm: 19 });
    expect(getInnerPageSizeCm(SQUARE_30)).toEqual({ wCm: 29, hCm: 29 });
    expect(getInnerPageSizeCm(VERTICAL)).toEqual({ wCm: 20, hCm: 27 });
    expect(getInnerPageSizeCm(HORIZONTAL)).toEqual({ wCm: 27, hCm: 20 });
    // Pedidos antiguos sin tamaño: el 20x20 por defecto.
    expect(getInnerPageSizeCm(undefined)).toEqual({ wCm: 19, hCm: 19 });
  });

  it('el editor dibuja la página con la misma proporción que se imprime', () => {
    expect(PAGE_ASPECT_RATIO.square).toBe(1);
    expect(PAGE_ASPECT_RATIO.vertical).toBeCloseTo(20 / 27);
    expect(PAGE_ASPECT_RATIO.horizontal).toBeCloseTo(27 / 20);
    expect(getPageAspectRatioCss(VERTICAL)).toBe('20 / 27');
    expect(getPageAspectRatioCss(HORIZONTAL)).toBe('27 / 20');
    expect(getPageAspectRatioCss(SQUARE_30)).toBe('29 / 29');
  });
});

describe('getAlbumFormat', () => {
  it('reconoce los cuatro tamaños del catálogo', () => {
    expect(getAlbumFormat(SQUARE_20)).toBe('square');
    expect(getAlbumFormat(SQUARE_30)).toBe('square');
    expect(getAlbumFormat(HORIZONTAL)).toBe('horizontal');
    expect(getAlbumFormat(VERTICAL)).toBe('vertical');
  });

  it('cae en cuadrado cuando el tamaño no dice orientación', () => {
    expect(getAlbumFormat('')).toBe('square');
    expect(getAlbumFormat(undefined)).toBe('square');
  });
});

describe('getAllowedPhotosPerPage', () => {
  it('20x20 y 30x30 admiten los mismos conteos', () => {
    expect(getAllowedPhotosPerPage(SQUARE_20)).toEqual([1, 2, 3, 4, 9]);
    expect(getAllowedPhotosPerPage(SQUARE_30)).toEqual([1, 2, 3, 4, 9]);
  });

  it('horizontal y vertical admiten 6 y 9 desde los pliegos de noviembre de 2026', () => {
    expect(getAllowedPhotosPerPage(VERTICAL)).toEqual([1, 2, 3, 4, 6, 9]);
    expect(getAllowedPhotosPerPage(HORIZONTAL)).toEqual([1, 2, 3, 4, 6, 9]);
  });
});

describe('getClosestAllowed', () => {
  it('sube 5 fotos a la página de 6', () => {
    expect(getClosestAllowed(5, VERTICAL)).toBe(6);
    expect(getClosestAllowed(5, HORIZONTAL)).toBe(6);
    expect(getClosestAllowed(4, VERTICAL)).toBe(4);
  });

  it('tope al máximo del formato cuando no cabe', () => {
    expect(getClosestAllowed(12, VERTICAL)).toBe(9);
    expect(getClosestAllowed(7, HORIZONTAL)).toBe(9);
    expect(getClosestAllowed(12, SQUARE_20)).toBe(9);
  });
});

describe('getPageSlots', () => {
  it('devuelve un marco por foto en todos los layouts del pliego', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      for (const count of getAllowedPhotosPerPage(size)) {
        expect(getPageSlots(count, 'grid', size)).toHaveLength(count);
      }
    }
  });

  it('ningún marco se sale de la página, en ninguna variante', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      for (const count of getAllowedPhotosPerPage(size)) {
        for (const variant of getPageVariants(count, size)) {
          for (const s of getPageSlots(count, variant.id, size)) {
            expect(s.x).toBeGreaterThanOrEqual(0);
            expect(s.y).toBeGreaterThanOrEqual(0);
            expect(s.x + s.w).toBeLessThanOrEqual(100.01);
            expect(s.y + s.h).toBeLessThanOrEqual(100.01);
          }
        }
      }
    }
  });

  it('los bloques quedan centrados en la página, en toda variante', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      for (const count of getAllowedPhotosPerPage(size)) {
        for (const variant of getPageVariants(count, size)) {
          const slots = getPageSlots(count, variant.id, size);
          const left = Math.min(...slots.map(s => s.x));
          const right = 100 - Math.max(...slots.map(s => s.x + s.w));
          const top = Math.min(...slots.map(s => s.y));
          const bottom = 100 - Math.max(...slots.map(s => s.y + s.h));
          expect(near(left, right, 0.02)).toBe(true);
          expect(near(top, bottom, 0.02)).toBe(true);
        }
      }
    }
  });

  it('las variantes de 1 foto tienen las proporciones del pliego', () => {
    const ratioOf = (size: string, id: string) => slotRatio(getPageSlots(1, id, size)[0], size);
    // Cuadrado: cuadrada con margen, a sangre, vertical 0,70 y horizontal 1,43.
    expect(near(ratioOf(SQUARE_20, 'margin'), 1)).toBe(true);
    expect(near(ratioOf(SQUARE_20, 'bleed'), 1)).toBe(true);
    expect(near(ratioOf(SQUARE_20, 'portrait'), 0.7)).toBe(true);
    expect(near(ratioOf(SQUARE_20, 'landscape'), 1.43)).toBe(true);
    // Las que van a 1 cm de margen se calculan con la hoja real, así que la
    // proporción se mide en cm: panorámica 2,03, vertical estrecha 0,67 y,
    // en el vertical, la horizontal 1,17.
    const realRatioOf = (size: string, id: string) => {
      const s = getPageSlots(1, id, size)[0];
      const { wCm, hCm } = getInnerPageSizeCm(size);
      return (s.w * wCm) / (s.h * hCm);
    };
    expect(realRatioOf(HORIZONTAL, 'panorama')).toBeCloseTo(2.03, 2);
    expect(realRatioOf(HORIZONTAL, 'portrait')).toBeCloseTo(0.67, 2);
    expect(realRatioOf(VERTICAL, 'landscape')).toBeCloseTo(1.17, 2);
    expect(realRatioOf(SQUARE_30, 'portrait')).toBeCloseTo(0.7, 2);
  });

  it('las de 1 foto vertical, horizontal y panorámica quedan a 1 cm del borde y centradas', () => {
    const cases: [string, string][] = [
      [SQUARE_20, 'portrait'], [SQUARE_20, 'landscape'],
      [SQUARE_30, 'portrait'], [SQUARE_30, 'landscape'],
      [HORIZONTAL, 'panorama'], [HORIZONTAL, 'portrait'],
      [VERTICAL, 'landscape'],
    ];
    for (const [size, id] of cases) {
      const s = getPageSlots(1, id, size)[0];
      const { wCm, hCm } = getInnerPageSizeCm(size);
      const left = (s.x / 100) * wCm;
      const top = (s.y / 100) * hCm;
      const right = wCm - left - (s.w / 100) * wCm;
      const bottom = hCm - top - (s.h / 100) * hCm;
      // Centrada en los dos ejes.
      expect(left).toBeCloseTo(right, 6);
      expect(top).toBeCloseTo(bottom, 6);
      // El lado más ajustado queda a 1 cm exacto, y el otro nunca por debajo.
      expect(Math.min(left, top)).toBeCloseTo(1, 6);
      expect(Math.max(left, top)).toBeGreaterThanOrEqual(1);
    }
  });

  it('respeta las proporciones de slot del pliego', () => {
    // Cuadrado: 3 verticales en fila (0,75) y 9 cuadradas (1,00).
    expect(near(slotRatio(getPageSlots(3, 'grid', SQUARE_20)[0], SQUARE_20), 0.75)).toBe(true);
    expect(near(slotRatio(getPageSlots(9, 'grid', SQUARE_20)[0], SQUARE_20), 1)).toBe(true);
    // Horizontal: 6 slots cuadrados aunque la página sea 4:3, y la panorámica 2,03.
    expect(near(slotRatio(getPageSlots(6, 'grid', HORIZONTAL)[0], HORIZONTAL), 1)).toBe(true);
    expect(near(slotRatio(getPageSlots(2, 'column', HORIZONTAL)[0], HORIZONTAL), 2.03)).toBe(true);
    // Vertical: slots de 0,73 tanto en la fila de 3 como en el 3x2.
    expect(near(slotRatio(getPageSlots(3, 'grid', VERTICAL)[0], VERTICAL), 0.73)).toBe(true);
    expect(near(slotRatio(getPageSlots(6, 'grid', VERTICAL)[0], VERTICAL), 0.73)).toBe(true);
  });

  it('mantiene los márgenes propios de cada layout', () => {
    // 17,3 % a los lados en las dos apiladas del cuadrado, contra 3,2 % en el 3x3.
    expect(getPageSlots(2, 'column', SQUARE_20)[0].x).toBeCloseTo(17.34, 1);
    expect(getPageSlots(9, 'grid', SQUARE_20)[0].x).toBeCloseTo(3.23, 1);
    // 13,2 % en el 2x2 horizontal, contra 2,7 % en el 3x2.
    expect(getPageSlots(4, 'grid', HORIZONTAL)[0].x).toBeCloseTo(13.23, 1);
    expect(getPageSlots(6, 'grid', HORIZONTAL)[0].x).toBeCloseTo(2.65, 1);
  });

  it('3 fotos van en fila en los tres formatos', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      const slots = getPageSlots(3, 'grid', size);
      expect(new Set(slots.map(s => s.y)).size).toBe(1);   // una sola fila
      expect(new Set(slots.map(s => s.x)).size).toBe(3);   // tres columnas
    }
  });

  it('6 fotos van en 3 columnas por 2 filas', () => {
    for (const size of [HORIZONTAL, VERTICAL]) {
      const slots = getPageSlots(6, 'grid', size);
      expect(new Set(slots.map(s => s.x)).size).toBe(3);
      expect(new Set(slots.map(s => s.y)).size).toBe(2);
    }
  });

  it('la orientación en columna solo cambia las páginas de 2 del pliego', () => {
    expect(getPageSlots(2, 'column', SQUARE_20)).not.toEqual(getPageSlots(2, 'grid', SQUARE_20));
    expect(getPageSlots(2, 'column', HORIZONTAL)).not.toEqual(getPageSlots(2, 'grid', HORIZONTAL));
    // Vertical solo tiene las apiladas, y no hay 3 apiladas en ningún formato.
    expect(getPageSlots(2, 'column', VERTICAL)).toEqual(getPageSlots(2, 'grid', VERTICAL));
    expect(getPageSlots(3, 'column', SQUARE_20)).toEqual(getPageSlots(3, 'grid', SQUARE_20));
  });

  it('usa la cuadrícula de reserva para conteos que el pliego no define', () => {
    // Una página de 5 fotos solo puede venir del reparto "a ojo" anterior.
    const legacy = getPageSlots(5, 'grid', VERTICAL);
    expect(legacy).toHaveLength(5);
    expect(legacy[0].x).toBeCloseTo(4, 5);
    expect(new Set(legacy.map(s => s.x)).size).toBe(3);
    expect(new Set(legacy.map(s => s.y)).size).toBe(2);
  });

  it('la página vertical de 4 es el 2x2 del pliego de septiembre, no la reserva', () => {
    const slots = getPageSlots(4, 'grid', VERTICAL);
    expect(slots).toHaveLength(4);
    expect(new Set(slots.map(s => s.x)).size).toBe(2);
    expect(new Set(slots.map(s => s.y)).size).toBe(2);
    // Márgenes de 7,1 % a los lados y 6,8 % arriba y abajo; slots de 0,745.
    expect(slots[0].x).toBeCloseTo(7.07, 1);
    expect(slots[0].y).toBeCloseTo(6.8, 1);
    expect(near(slotRatio(slots[0], VERTICAL), 0.745)).toBe(true);
    // Calle de ~5,6 % en los dos ejes.
    expect(slots[1].x - (slots[0].x + slots[0].w)).toBeCloseTo(5.66, 1);
    expect(slots[2].y - (slots[0].y + slots[0].h)).toBeCloseTo(5.63, 1);
  });
});

describe('getPageVariants', () => {
  it('ofrece las cuatro páginas de 1 foto del pliego', () => {
    expect(getPageVariants(1, SQUARE_20).map(v => v.id)).toEqual(['margin', 'bleed', 'portrait', 'landscape']);
    expect(getPageVariants(1, HORIZONTAL).map(v => v.id)).toEqual(['margin', 'bleed', 'panorama', 'portrait']);
    // Vertical solo trae tres: no hay variante vertical estrecha.
    expect(getPageVariants(1, VERTICAL).map(v => v.id)).toEqual(['margin', 'bleed', 'landscape']);
  });

  it('las páginas de 2 del pliego de noviembre', () => {
    // Cuadrado y vertical ganan la foto sobre fondo; horizontal no la trae.
    expect(getPageVariants(2, SQUARE_20).map(v => v.id)).toEqual(['row', 'column', 'overlay']);
    expect(getPageVariants(2, HORIZONTAL).map(v => v.id)).toEqual(['row', 'column']);
    expect(getPageVariants(2, VERTICAL).map(v => v.id)).toEqual(['row', 'overlay']);
  });

  it('las páginas de 3 son la fila y las dos combinaciones de dos y una ancha', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      expect(getPageVariants(3, size).map(v => v.id)).toEqual(['row', 'twoTop', 'twoBottom']);
    }
  });

  it('4, 6 y 9 fotos tienen una sola página', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      for (const count of getAllowedPhotosPerPage(size)) {
        if (count <= 3) continue;
        expect(getPageVariants(count, size)).toHaveLength(1);
      }
    }
  });

  it('la foto sobre fondo pinta primero el fondo a sangre y encima la foto con borde', () => {
    for (const size of [SQUARE_20, VERTICAL]) {
      const [bg, fg] = getPageSlots(2, 'overlay', size);
      expect(bg).toEqual({ x: 0, y: 0, w: 100, h: 100 });
      expect(fg.x).toBeCloseTo(10, 5);
      expect(fg.x + fg.w).toBeCloseTo(90, 5);
    }
  });

  it('en «dos arriba» y «una arriba» la ancha ocupa lo mismo que las dos juntas', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      const top = getPageSlots(3, 'twoTop', size);
      const bottom = getPageSlots(3, 'twoBottom', size);
      expect(top[0].y).toBe(top[1].y);
      expect(top[2].y).toBeGreaterThan(top[0].y + top[0].h);
      expect(bottom[1].y).toBe(bottom[2].y);
      expect(bottom[1].y).toBeGreaterThan(bottom[0].y + bottom[0].h);
      for (const [pair, wide] of [[top.slice(0, 2), top[2]], [bottom.slice(1), bottom[0]]] as const) {
        expect(pair[0].x).toBeCloseTo(wide.x, 5);
        expect(pair[1].x + pair[1].w).toBeCloseTo(wide.x + wide.w, 5);
      }
    }
  });

  it('el 3×3 de horizontal y vertical: slots cuadrados y bloque centrado', () => {
    for (const size of [HORIZONTAL, VERTICAL]) {
      expect(getAllowedPhotosPerPage(size)).toContain(9);
      const slots = getPageSlots(9, 'row', size);
      expect(slots).toHaveLength(9);
      expect(new Set(slots.map(s => s.x)).size).toBe(3);
      expect(new Set(slots.map(s => s.y)).size).toBe(3);
      expect(near(slotRatio(slots[0], size), 1, 0.02)).toBe(true);
      const left = slots[0].x, right = 100 - (slots[2].x + slots[2].w);
      const top = slots[0].y, bottom = 100 - (slots[8].y + slots[8].h);
      expect(near(left, right, 0.02)).toBe(true);
      expect(near(top, bottom, 0.02)).toBe(true);
    }
  });

  it('está vacío para los conteos que el pliego no define', () => {
    expect(getPageVariants(5, VERTICAL)).toEqual([]);
    expect(getPageVariants(7, SQUARE_20)).toEqual([]);
  });

  it('toda variante trae un marco por foto y una etiqueta', () => {
    for (const size of [SQUARE_20, HORIZONTAL, VERTICAL]) {
      for (const count of getAllowedPhotosPerPage(size)) {
        for (const v of getPageVariants(count, size)) {
          expect(v.slots).toHaveLength(count);
          expect(v.label.length).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('getSelectedVariantId', () => {
  it('el valor viejo «grid» cae en la variante por defecto', () => {
    expect(getSelectedVariantId(1, 'grid', SQUARE_20)).toBe('margin');
    expect(getSelectedVariantId(2, 'grid', SQUARE_20)).toBe('row');
    expect(getSelectedVariantId(2, undefined, HORIZONTAL)).toBe('row');
  });

  it('respeta la variante elegida', () => {
    expect(getSelectedVariantId(1, 'bleed', SQUARE_20)).toBe('bleed');
    expect(getSelectedVariantId(2, 'column', HORIZONTAL)).toBe('column');
  });

  it('una variante que el formato no tiene cae en la de por defecto', () => {
    expect(getSelectedVariantId(2, 'column', VERTICAL)).toBe('row');
    expect(getSelectedVariantId(1, 'portrait', VERTICAL)).toBe('margin');
  });

  it('es nulo donde no hay nada que elegir', () => {
    expect(getSelectedVariantId(5, 'grid', VERTICAL)).toBe(null);
  });
});
