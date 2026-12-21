import { describe, expect, it } from 'vitest';
import { buildAlbumPdfFileName, buildCalendarPdfFileName, buildExportPrefix, formatExportDate, getClientInitials } from './exportFileNames';

describe('getClientInitials', () => {
  it('toma 2 letras del nombre y 2 del apellido', () => {
    expect(getClientInitials('José Pérez')).toBe('JoPe');
  });

  it('usa la última palabra como apellido', () => {
    expect(getClientInitials('maría  josé ÁLVAREZ')).toBe('MaAl');
  });

  it('con una sola palabra usa solo el nombre', () => {
    expect(getClientInitials('Ñoño')).toBe('No');
  });

  it('sin nombre devuelve XX', () => {
    expect(getClientInitials(undefined)).toBe('XX');
    expect(getClientInitials('   ')).toBe('XX');
  });
});

describe('formatExportDate', () => {
  it('formatea AAAAMMDD en hora local', () => {
    expect(formatExportDate(new Date(2026, 10, 3, 15, 30).toISOString())).toBe('20261103');
  });

  it('fecha inválida o ausente', () => {
    expect(formatExportDate(undefined)).toBe('sinfecha');
    expect(formatExportDate('no-es-fecha')).toBe('sinfecha');
  });
});

describe('buildExportPrefix', () => {
  it('une iniciales, tipo y fecha con _', () => {
    const iso = new Date(2026, 0, 9).toISOString();
    expect(buildExportPrefix({ clientName: 'Ana Gómez', productCode: 'ALB', lastEditedAt: iso })).toBe('AnGo_ALB_20260109');
    expect(buildExportPrefix({ clientName: 'Ana Gómez', productCode: 'YC', lastEditedAt: iso })).toBe('AnGo_YC_20260109');
  });
});

describe('buildAlbumPdfFileName', () => {
  it('nombre del cliente, parte y tamaño del álbum', () => {
    expect(buildAlbumPdfFileName({ clientName: 'Esteban Carbonell', part: 'inner', widthCm: 30, heightCm: 30 }))
      .toBe('Esteban Carbonell - páginas internas - álbum 30x30.pdf');
    expect(buildAlbumPdfFileName({ clientName: 'Esteban Carbonell', part: 'cover', widthCm: 30, heightCm: 30 }))
      .toBe('Esteban Carbonell - carátula - álbum 30x30.pdf');
  });

  it('limpia caracteres no válidos y espacios de más', () => {
    expect(buildAlbumPdfFileName({ clientName: '  Ana  / Gómez: ', part: 'cover', widthCm: 21, heightCm: 28 }))
      .toBe('Ana Gómez - carátula - álbum 21x28.pdf');
  });

  it('sin nombre', () => {
    expect(buildAlbumPdfFileName({ clientName: undefined, part: 'inner', widthCm: 20, heightCm: 20 }))
      .toBe('Sin nombre - páginas internas - álbum 20x20.pdf');
  });
});

describe('buildCalendarPdfFileName', () => {
  it('escritorio con _ como separador decimal', () => {
    expect(buildCalendarPdfFileName({ clientName: 'Esteban Carbonell', calendarType: 'desk', widthCm: 12.5, heightCm: 17.5 }))
      .toBe('Esteban Carbonell - calendario de escritorio 12_5x17_5.pdf');
  });

  it('pared', () => {
    expect(buildCalendarPdfFileName({ clientName: 'Esteban Carbonell', calendarType: 'wall', widthCm: 30, heightCm: 22 }))
      .toBe('Esteban Carbonell - calendario de pared 30x22.pdf');
  });
});

describe('compras de varios productos', () => {
  const album = { clientName: 'Esteban Carbonell', widthCm: 30, heightCm: 30 };

  it('añade el número del pedido, igual que «Compra 1/4»', () => {
    expect(buildAlbumPdfFileName({ ...album, part: 'cover', purchase: { index: 0, count: 4 } }))
      .toBe('Esteban Carbonell - carátula - álbum 30x30_1-4.pdf');
    expect(buildAlbumPdfFileName({ ...album, part: 'inner', purchase: { index: 3, count: 4 } }))
      .toBe('Esteban Carbonell - páginas internas - álbum 30x30_4-4.pdf');
    expect(buildCalendarPdfFileName({ clientName: 'Esteban Carbonell', calendarType: 'desk', widthCm: 12.5, heightCm: 17.5, purchase: { index: 1, count: 4 } }))
      .toBe('Esteban Carbonell - calendario de escritorio 12_5x17_5_2-4.pdf');
  });

  it('un pedido suelto no lleva número', () => {
    expect(buildAlbumPdfFileName({ ...album, part: 'cover', purchase: null })).toBe('Esteban Carbonell - carátula - álbum 30x30.pdf');
    expect(buildAlbumPdfFileName({ ...album, part: 'cover', purchase: { index: 0, count: 1 } })).toBe('Esteban Carbonell - carátula - álbum 30x30.pdf');
  });
});
