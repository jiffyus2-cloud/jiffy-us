import { describe, it, expect, beforeEach } from 'vitest';
import { collectDesignPhotos, collectOrderPhotos, describePhotoLocations, getOrderPhotoKind, checkImageLoads, findBrokenPhotos, quickStatusFromMetadata, __clearImageOkCache } from './photoHealth';

describe('checkImageLoads', () => {
  beforeEach(() => __clearImageOkCache());
  const noSleep = async () => {};
  const loaderFrom = (results: Array<'ok' | 'error' | 'timeout'>) => {
    let i = 0;
    const loader = async () => results[Math.min(i++, results.length - 1)];
    return { loader: loader as any, calls: () => i };
  };

  it('por defecto (editor) da por rota una foto tras 2 fallos', async () => {
    const l = loaderFrom(['error', 'error', 'ok']);
    expect(await checkImageLoads('u', { loader: l.loader, sleep: noSleep })).toBe(false);
    expect(l.calls()).toBe(2);
  });

  it('con más intentos (PDF) un error pasajero de Storage no cancela', async () => {
    const l = loaderFrom(['error', 'error', 'ok']);
    expect(await checkImageLoads('u', { attempts: 4, loader: l.loader, sleep: noSleep })).toBe(true);
    expect(l.calls()).toBe(3);
  });

  it('sigue marcando como rota una foto que falla siempre', async () => {
    const l = loaderFrom(['error']);
    expect(await checkImageLoads('u', { attempts: 4, loader: l.loader, sleep: noSleep })).toBe(false);
    expect(l.calls()).toBe(4);
  });
});

describe('collectDesignPhotos', () => {
  it('álbum: portada + cada foto con su página y marco, sin huecos', () => {
    const refs = collectDesignPhotos([['a', null, 'b'], ['c']], 'cover', 'album');
    expect(refs).toEqual([
      { url: 'cover', pageIndex: -1, slotIndex: -1 },
      { url: 'a', pageIndex: 0, slotIndex: 0 },
      { url: 'b', pageIndex: 0, slotIndex: 2 },
      { url: 'c', pageIndex: 1, slotIndex: 0 },
    ]);
  });

  it('calendario: una foto por posición (string o [string]), conservando el índice', () => {
    expect(collectDesignPhotos(['x', '', ['y']], undefined, 'calendar')).toEqual([
      { url: 'x', pageIndex: 0, slotIndex: 0 },
      { url: 'y', pageIndex: 2, slotIndex: 0 },
    ]);
  });
});

describe('collectOrderPhotos / getOrderPhotoKind', () => {
  it('lee pages[].images y la portada de un álbum guardado', () => {
    const order = { product: { type: 'album' }, coverData: { image: 'c' }, pages: [{ images: ['p1'] }, { images: [null, 'p2'] }] };
    expect(getOrderPhotoKind(order)).toBe('album');
    expect(collectOrderPhotos(order, 'album').map(r => `${r.pageIndex}:${r.url}`)).toEqual(['-1:c', '0:p1', '1:p2']);
  });

  it('un calendario usa photos y no la portada', () => {
    const order = { productType: 'calendar', coverData: { image: 'c' }, photos: ['m1', 'm2'] };
    expect(getOrderPhotoKind(order)).toBe('calendar');
    expect(collectOrderPhotos(order, 'calendar').map(r => r.url)).toEqual(['m1', 'm2']);
  });
});

describe('describePhotoLocations', () => {
  const ref = (pageIndex: number) => ({ url: `u${pageIndex}`, pageIndex, slotIndex: 0 });

  it('nombra la portada y las páginas (1-based, sin repetir, ordenadas)', () => {
    expect(describePhotoLocations([ref(64), ref(62), ref(63), ref(63), ref(-1)], 'album'))
      .toBe('la portada y las páginas 63, 64 y 65');
  });

  it('singular y calendario', () => {
    expect(describePhotoLocations([ref(4)], 'album')).toBe('la página 5');
    expect(describePhotoLocations([ref(0), ref(2)], 'calendar')).toBe('las fotos 1 y 3');
  });

  it('acorta listas largas', () => {
    const refs = Array.from({ length: 15 }, (_, i) => ref(i));
    expect(describePhotoLocations(refs, 'album')).toBe('las páginas 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 y 3 más');
  });
});

describe('quickStatusFromMetadata', () => {
  it('JPEG con tamaño: carga seguro', () => {
    expect(quickStatusFromMetadata({ size: 1200, contentType: 'image/jpeg' })).toBe('ok');
  });
  it('vacío o inexistente: rota', () => {
    expect(quickStatusFromMetadata({ size: 0, contentType: 'image/jpeg' })).toBe('broken');
    expect(quickStatusFromMetadata(null)).toBe('broken');
  });
  it('HEIC o tipo desconocido: hay que cargarla de verdad', () => {
    expect(quickStatusFromMetadata({ size: 1200, contentType: 'image/heic' })).toBe('unknown');
    expect(quickStatusFromMetadata({ size: 1200, contentType: 'application/octet-stream' })).toBe('unknown');
  });
});

describe('findBrokenPhotos con comprobación rápida', () => {
  beforeEach(() => __clearImageOkCache());
  const r = (url: string, pageIndex = 0) => ({ url, pageIndex, slotIndex: 0 });

  it('no comprueba las confiables y solo carga entera lo dudoso', async () => {
    const quick: string[] = [];
    const progress: number[] = [];
    const broken = await findBrokenPhotos(
      [r('propia'), r('ok'), r('rota', 2), r('heic', 3)],
      {
        trusted: new Set(['propia']),
        quickCheck: async url => {
          quick.push(url);
          return url === 'ok' ? 'ok' : url === 'rota' ? 'broken' : 'unknown';
        },
        onProgress: done => progress.push(done),
      },
    );
    expect(quick.sort()).toEqual(['heic', 'ok', 'rota']);
    // En Node no hay `Image`: la carga completa de 'heic' se da por buena.
    expect(broken.map(b => b.url)).toEqual(['rota']);
    expect(progress[progress.length - 1]).toBe(4);
  });

  it('si la comprobación rápida falla, la foto se carga de verdad', async () => {
    const broken = await findBrokenPhotos([r('x')], { quickCheck: async () => { throw new Error('red'); } });
    expect(broken).toEqual([]);
  });
});
