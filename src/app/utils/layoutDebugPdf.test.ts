import { describe, it, expect } from 'vitest';
import { buildLayoutDebugPdf, listLayoutDebugPages } from './layoutDebugPdf';
import { getPageVariants, getAllowedPhotosPerPage } from './pageLayouts';

describe('PDF de revisión de layouts', () => {
  it('incluye todas las variantes de los cuatro tamaños', () => {
    const pages = listLayoutDebugPages();
    const expected = ['Cuadrado 20x20 cm', 'Cuadrado 30x30 cm', 'Vertical 28x21 cm', 'Horizontal 21x28 cm']
      .reduce((n, size) => n + getAllowedPhotosPerPage(size)
        .reduce((m, c) => m + getPageVariants(c, size).length, 0), 0);
    expect(pages).toHaveLength(expected);
  });

  it('cada hoja sale a la medida real del interior', () => {
    const pdf = buildLayoutDebugPdf();
    const pages = listLayoutDebugPages();
    expect(pdf.getNumberOfPages()).toBe(pages.length);
    pages.forEach((p, i) => {
      pdf.setPage(i + 1);
      expect(pdf.internal.pageSize.getWidth()).toBeCloseTo(p.wCm, 2);
      expect(pdf.internal.pageSize.getHeight()).toBeCloseTo(p.hCm, 2);
    });
    const sizes = new Set(pages.map(p => `${p.wCm}x${p.hCm}`));
    expect([...sizes].sort()).toEqual(['19x19', '20x27', '27x20', '29x29']);
  });
});
