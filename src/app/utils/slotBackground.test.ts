import { describe, expect, it } from 'vitest';
import {
  cropShowsBackground, cropShowsBackgroundForAnyPhoto, describeSlotFindings,
  getCoverPhotoAspects, inspectOrderSlots, resolvePendingSlots,
} from './slotBackground';

const crop = (x: number, y: number, zoom: number, rotation = 0) => ({ x, y, zoom, rotation });

describe('cropShowsBackground', () => {
  it('la foto centrada a zoom 1 llena el marco sea cual sea su proporción', () => {
    for (const image of [0.5, 1, 1.78]) expect(cropShowsBackground(crop(50, 50, 1), 1.3, image)).toBe(false);
    expect(cropShowsBackgroundForAnyPhoto(crop(50, 50, 1), 1.3)).toBe(false);
    expect(cropShowsBackgroundForAnyPhoto(undefined, 1.3)).toBe(false);
  });

  it('con zoom alejado siempre se ve el fondo', () => {
    expect(cropShowsBackground(crop(50, 50, 0.8), 1, 1.5)).toBe(true);
    expect(cropShowsBackgroundForAnyPhoto(crop(50, 50, 0.8), 1)).toBe(true);
  });

  it('correr la foto por el lado que sobra no deja fondo; por el lado justo, sí', () => {
    // Foto 2:1 en marco cuadrado: sobra ancho (x entre 25 y 75).
    expect(cropShowsBackground(crop(25, 50, 1), 1, 2)).toBe(false);
    expect(cropShowsBackground(crop(20, 50, 1), 1, 2)).toBe(true);
    expect(cropShowsBackground(crop(50, 45, 1), 1, 2)).toBe(true);
    expect(cropShowsBackgroundForAnyPhoto(crop(25, 50, 1), 1)).toBe(null);
  });

  it('tolera el redondeo del recorte guardado', () => {
    expect(cropShowsBackground(crop(24.8, 50, 1), 1, 2)).toBe(false);
  });

  it('un giro sin acercar deja esquinas; con zoom suficiente, no', () => {
    expect(cropShowsBackground(crop(50, 50, 1, 10), 1, 1)).toBe(true);
    expect(cropShowsBackground(crop(50, 50, 1.3, 10), 1, 1)).toBe(false);
    expect(cropShowsBackground(crop(50, 50, 1, 90), 1, 1)).toBe(false);
    expect(cropShowsBackground(crop(50, 50, 1, 90), 1, 2)).toBe(false);
    expect(cropShowsBackground(crop(50, 50, 1, 90), 2, 2)).toBe(true);
  });

  it('nunca contradice al cálculo exacto cuando responde sin conocer la foto', () => {
    for (const frame of [0.6, 1, 1.5]) for (const x of [10, 40, 50, 70]) for (const y of [30, 50, 55])
      for (const zoom of [0.7, 1, 1.4]) for (const rot of [0, 15, 90, 180]) {
        const guess = cropShowsBackgroundForAnyPhoto(crop(x, y, zoom, rot), frame);
        if (guess === null) continue;
        for (const image of [0.4, 0.75, 1, 1.5, 3]) expect(cropShowsBackground(crop(x, y, zoom, rot), frame, image)).toBe(guess);
      }
  });
});

const album = (pages: any[], extra: any = {}) => ({
  product: { type: 'album' }, customization: { size: 'Cuadrado 20x20 cm', coverType: 'Papel' },
  coverData: { image: 'https://x/cover', layout: 1 }, pages, ...extra,
});

describe('inspectOrderSlots', () => {
  it('no marca un álbum bien encuadrado ni los marcos con texto', () => {
    const order = album([
      { images: ['https://x/a'], crops: { 0: crop(50, 50, 1) }, variant: 1 },
      { images: [null], texts: { 0: { text: 'Hola' } }, variant: 1 },
    ]);
    expect(inspectOrderSlots(order)).toEqual({ findings: [], pending: [] });
  });

  it('marca fotos alejadas, marcos vacíos y cajas de texto en blanco', () => {
    const order = album([
      { images: ['https://x/a'], crops: { 0: crop(50, 50, 0.7) }, variant: 1 },
      { images: [null], variant: 1 },
      { images: [null], texts: { 0: { text: '  ' } }, variant: 1 },
    ]);
    const { findings } = inspectOrderSlots(order);
    expect(findings.map(f => [f.pageIndex, f.kind])).toEqual([[0, 'gap'], [1, 'empty'], [2, 'empty']]);
    expect(describeSlotFindings(findings, order)).toEqual([
      '1 foto no llena su marco: la página 1',
      '2 marcos vacíos: las páginas 2 y 3',
    ]);
  });

  it('la portada de papel sin foto se marca; la de tela, no', () => {
    const noPhoto = { coverData: { image: '', layout: 1 } };
    expect(inspectOrderSlots(album([], noPhoto)).findings).toEqual([{ pageIndex: -1, slotIndex: 0, kind: 'empty' }]);
    expect(inspectOrderSlots(album([], { ...noPhoto, customization: { size: '20x20', coverType: 'Tela' } })).findings).toEqual([]);
  });

  it('mide solo las fotos dudosas y no marca las que no se pudieron medir', async () => {
    const order = album([
      { images: ['https://x/wide'], crops: { 0: crop(30, 50, 1) }, variant: 1 },
      { images: ['https://x/tall'], crops: { 0: crop(30, 50, 1) }, variant: 1 },
      { images: ['https://x/broken'], crops: { 0: crop(30, 50, 1) }, variant: 1 },
    ]);
    const { findings, pending } = inspectOrderSlots(order);
    expect(findings).toEqual([]);
    expect(pending).toHaveLength(3);
    const result = await resolvePendingSlots(pending, async url =>
      url.endsWith('wide') ? 3 : url.endsWith('tall') ? 0.5 : null);
    expect(result).toEqual({ findings: [{ pageIndex: 1, slotIndex: 0, kind: 'gap' }], unknown: 1 });
  });

  it('revisa los calendarios por mes', () => {
    const photos = Array.from({ length: 12 }, (_, i) => `https://x/${i}`);
    photos[3] = '';
    const order = { product: { type: 'calendar' }, customization: { type: 'desk', year: 2027, startMonth: 1 }, photos, photoCrops: { 1: crop(50, 50, 0.5) } };
    const { findings } = inspectOrderSlots(order);
    expect(describeSlotFindings(findings, order)).toEqual(['1 foto no llena su marco: Febrero', '1 marco vacío: Abril']);
  });

  it('ignora los álbumes personalizados, que no tienen diseño', () => {
    expect(inspectOrderSlots({ productType: 'custom-album' })).toEqual({ findings: [], pending: [] });
  });
});

it('la portada 20x20 se comprueba también con el panel impreso, más angosto', () => {
  expect(getCoverPhotoAspects('Cuadrado 20x20 cm', 5)).toEqual([1, 0.95]);
  expect(getCoverPhotoAspects('Cuadrado 30x30 cm', 5)).toEqual([1]);
  expect(getCoverPhotoAspects('Vertical 28x21 cm', 5)).toEqual([]);
});
