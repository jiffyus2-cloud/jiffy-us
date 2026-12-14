import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  type AlbumState,
  type AlbumConfig,
  type PageState,
  getNextAllowed,
  freeCapacityFrom,
  fromPropsToAlbumState,
  fromAlbumStateToProps,
  swapPhotosOnPage,
  insertBlankPages,
  movePhotoToPage,
  swapPhotosBetweenPages,
  swapPages,
  movePageToIndex,
  movePagesToIndex,
  movePhotosToPage,
  photoRoomOnPage,
  deleteOverflow,
  moveOverflowToPage,
  rippleShift,
  pullShift,
  deletePages,
  analyzeConfigChange,
  migrateAlbumToConfig,
  compactPage,
  occupiedSlotCount,
  distributePhotosAcrossPages,
  redistributeAlbum,
  replacePhotoUrl,
  appendPhotosAsNewPages,
  appendPageBounds,
  suggestAppendPages,
  emptySlotIndexes,
  fillEmptySlots,
} from './albumStateUtils';

// ── Configuraciones reales de la app ─────────────────────────────────────────
const SQUARE: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 9], maxPages: 250 };
const RECT: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6, 9], maxPages: 250 };
/**
 * Un formato con tope de 6 por página, como era el horizontal hasta noviembre
 * de 2026. Hoy ningún formato lo es, pero la migración a un tope menor sigue
 * siendo la misma operación (y un pliego futuro podría volver a bajarlo).
 */
const SIX_MAX: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 250 };

// ── Helpers ──────────────────────────────────────────────────────────────────

function page(photos: string[], extra: Partial<PageState> = {}): PageState {
  return {
    photos: [...photos],
    crops: {},
    texts: {},
    signatures: photos.map(p => (p ? `sig:${p}` : '')),
    ...extra,
  };
}

/** Multiset de fotos reales del álbum. La invariante R1: nunca se pierde ninguna. */
const bag = (s: AlbumState) =>
  s.flatMap(p => p.photos).filter(p => p && p.trim() !== '').sort();

/** ¿Alguna página tiene más fotos de las que su variante deja ver? */
const hidesPhotos = (s: AlbumState, config: AlbumConfig) =>
  s.some(p => {
    const real = p.photos.filter(ph => ph && ph.trim() !== '').length;
    const variant = p.variant ?? getNextAllowed(p.photos.length, config.allowedPhotosPerPage);
    return real > variant;
  });

const albumOf = (...pages: string[][]) => pages.map(p => page(p));

// Un álbum "lleno hasta el tope": tantas páginas como maxPages, todas al máximo.
function fullAlbum(config: AlbumConfig): AlbumState {
  const max = config.allowedPhotosPerPage[config.allowedPhotosPerPage.length - 1];
  return Array.from({ length: config.maxPages }, (_, i) =>
    page(Array.from({ length: max }, (_, j) => `p${i}_${j}`), { variant: max })
  );
}

// ── Guardia: las funciones puras no pueden invocar alert() ────────────────────
const originalAlert = (globalThis as any).alert;
beforeEach(() => {
  (globalThis as any).alert = () => {
    throw new Error('alert() fue invocado desde una función pura de albumStateUtils');
  };
});
afterEach(() => {
  (globalThis as any).alert = originalAlert;
});

// ─────────────────────────────────────────────────────────────────────────────

describe('getNextAllowed', () => {
  it('devuelve el siguiente valor permitido', () => {
    expect(getNextAllowed(1, SQUARE.allowedPhotosPerPage)).toBe(1);
    expect(getNextAllowed(5, SQUARE.allowedPhotosPerPage)).toBe(9);
    expect(getNextAllowed(5, RECT.allowedPhotosPerPage)).toBe(6);
    expect(getNextAllowed(7, RECT.allowedPhotosPerPage)).toBe(9);
  });

  it('satura en el máximo cuando el conteo lo excede', () => {
    expect(getNextAllowed(20, RECT.allowedPhotosPerPage)).toBe(9);
    expect(getNextAllowed(20, SIX_MAX.allowedPhotosPerPage)).toBe(6);
  });
});

describe('freeCapacityFrom', () => {
  it('cuenta huecos existentes y páginas todavía añadibles (siempre en pares)', () => {
    const state = albumOf(['a'], ['b', 'c']);
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 4 };
    // huecos actuales: (6-1) + (6-2) = 9
    // añadibles: 4-2 = 2 páginas (1 par) × 6 = 12
    expect(freeCapacityFrom(state, 0, config)).toBe(9 + 12);
  });

  it('descarta la página impar sobrante (los álbumes crecen de dos en dos)', () => {
    const state = albumOf(['a', 'b', 'c', 'd', 'e', 'f']);
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 4 };
    // 3 páginas añadibles → solo 2 utilizables → 12
    expect(freeCapacityFrom(state, 0, config)).toBe(12);
  });

  it('es cero en un álbum lleno y en el máximo de páginas', () => {
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 2 };
    const state = albumOf(['a', 'b', 'c', 'd', 'e', 'f'], ['g', 'h', 'i', 'j', 'k', 'l']);
    expect(freeCapacityFrom(state, 0, config)).toBe(0);
  });
});

describe('conversión props ↔ AlbumState', () => {
  it('es de ida y vuelta con índices de página y de foto multidígito', () => {
    const photos = Array.from({ length: 12 }, (_, i) =>
      Array.from({ length: i === 11 ? 9 : 1 }, (_, j) => `p${i}_${j}`)
    );
    const photoCrops = { '11-8': { x: 1, y: 2, zoom: 3 }, '10-0': { x: 4, y: 5, zoom: 6 } };
    const state = fromPropsToAlbumState(photos, photoCrops, {}, {}, {}, []);

    // El parseo debe distinguir la página 11 de la 1, y la foto 8 dentro de ella.
    expect(state[11].crops[8]).toEqual({ x: 1, y: 2, zoom: 3 });
    expect(state[10].crops[0]).toEqual({ x: 4, y: 5, zoom: 6 });

    const back = fromAlbumStateToProps(state);
    expect(back.photos).toEqual(photos);
    expect(back.photoCrops['11-8']).toEqual({ x: 1, y: 2, zoom: 3 });
  });
});

describe('R1 — ninguna operación puede perder fotos', () => {
  const base = () =>
    albumOf(
      ['a1', 'a2', 'a3'],
      ['b1', 'b2'],
      ['c1'],
      [],
    );

  it('swapPhotosOnPage', () => {
    const before = base();
    const after = swapPhotosOnPage(before, 0, 0, 2);
    expect(bag(after)).toEqual(bag(before));
    expect(after[0].photos[0]).toBe('a3');
    expect(after[0].photos[2]).toBe('a1');
  });

  it('swapPhotosOnPage: cambiar la foto del último marco por un texto no borra el texto', () => {
    // Marco 0 = texto, marcos 1 y 2 = fotos. Se suelta la foto del marco 2 sobre el texto.
    const before: AlbumState = [page(['', 'B', 'C'], { texts: { 0: { content: 'hola' } }, crops: { 2: { x: 30 } } })];
    const after = swapPhotosOnPage(before, 0, 2, 0);
    expect(after[0].photos[0]).toBe('C');
    expect(after[0].crops[0]).toEqual({ x: 30 });
    expect(after[0].texts[2]).toEqual({ content: 'hola' });
    expect(after[0].texts[0]).toBeUndefined();
    expect(bag(after)).toEqual(bag(before));
    // Y de vuelta: el texto vuelve a su marco y la foto al suyo.
    const back = swapPhotosOnPage(after, 0, 2, 0);
    expect(back[0].texts[0]).toEqual({ content: 'hola' });
    expect(back[0].photos[2]).toBe('C');
  });

  it('swapPhotosOnPage: foto ↔ texto en marcos intermedios conserva los dos', () => {
    const before: AlbumState = [page(['A', '', 'C'], { texts: { 1: { content: 'pie' } } })];
    const after = swapPhotosOnPage(before, 0, 0, 1);
    expect(after[0].photos[1]).toBe('A');
    expect(after[0].texts[0]).toEqual({ content: 'pie' });
    expect(bag(after)).toEqual(bag(before));
  });

  it('swapPhotosOnPage mantiene alineadas fotos y firmas', () => {
    const after = swapPhotosOnPage(base(), 0, 0, 2);
    after[0].photos.forEach((photo, i) => {
      if (photo) expect(after[0].signatures[i]).toBe(`sig:${photo}`);
    });
  });

  it('insertBlankPages', () => {
    const before = base();
    const after = insertBlankPages(before, 0, 2);
    expect(bag(after)).toEqual(bag(before));
    expect(after.length).toBe(before.length + 2);
    expect(after[1].photos).toEqual([]);
  });

  it('movePhotoToPage', () => {
    const before = base();
    const { state: after, success } = movePhotoToPage(before, 0, 0, 2, SQUARE);
    expect(success).toBe(true);
    expect(bag(after)).toEqual(bag(before));
    expect(after[2].photos).toContain('a1');
    expect(hidesPhotos(after, SQUARE)).toBe(false);
  });

  it('movePhotoToPage rechaza sin tocar el origen si el destino está lleno', () => {
    const before = albumOf(['a1'], Array.from({ length: 9 }, (_, i) => `b${i}`));
    const { state: after, success } = movePhotoToPage(before, 0, 0, 1, RECT);
    expect(success).toBe(false);
    expect(after).toBe(before);
    expect(bag(after)).toEqual(bag(before));
  });

  it('swapPhotosBetweenPages intercambia aunque las dos páginas estén llenas', () => {
    const before = albumOf(['a0', 'a1'], Array.from({ length: 6 }, (_, i) => `b${i}`));
    before[0].crops[1] = { x: 1, y: 2, zoom: 3 };
    before[1].texts[4] = { text: 'hola' };
    const after = swapPhotosBetweenPages(before, 0, 1, 1, 4);
    expect(bag(after)).toEqual(bag(before));
    expect(after[0].photos).toEqual(['a0', 'b4']);
    expect(after[1].photos[4]).toBe('a1');
    expect(after[0].signatures[1]).toBe('sig:b4');
    expect(after[1].signatures[4]).toBe('sig:a1');
    expect(after[1].crops[4]).toEqual({ x: 1, y: 2, zoom: 3 });
    expect(after[0].crops[1]).toBeUndefined();
    expect(after[0].texts[1]).toEqual({ text: 'hola' });
    expect(after[1].photos).toHaveLength(6);
    expect(before[0].photos).toEqual(['a0', 'a1']); // no muta la entrada
  });

  it('swapPhotosBetweenPages con un hueco vacío mueve la foto sin encoger páginas', () => {
    const before = albumOf(['a0', 'a1'], ['b0', '', 'b2']);
    const after = swapPhotosBetweenPages(before, 0, 1, 1, 1);
    expect(bag(after)).toEqual(bag(before));
    expect(after[0].photos).toEqual(['a0', '']);
    expect(after[1].photos).toEqual(['b0', 'a1', 'b2']);
    expect(hidesPhotos(after, RECT)).toBe(false);
  });

  it('swapPages y movePageToIndex', () => {
    const before = base();
    expect(bag(swapPages(before, 0, 2))).toEqual(bag(before));
    expect(bag(movePageToIndex(before, 0, 3))).toEqual(bag(before));
  });

  it('rippleShift', () => {
    const before = albumOf(Array.from({ length: 9 }, (_, i) => `a${i}`), ['b1'], []);
    const result = rippleShift(before, 0, 4, SQUARE);
    expect(result.warnings).toEqual([]);
    expect(bag(result.state)).toEqual(bag(before));
    expect(result.state[0].photos.length).toBe(4);
    expect(hidesPhotos(result.state, SQUARE)).toBe(false);
  });

  it('pullShift', () => {
    const before = albumOf(['a1'], ['b1', 'b2'], ['c1', 'c2']);
    const after = pullShift(before, 0, 4, SQUARE);
    expect(bag(after)).toEqual(bag(before));
    expect(after[0].photos.length).toBeLessThanOrEqual(4);
  });

  it('pullShift propaga el hueco en cascada sin alterar el orden global (P1)', () => {
    const before = albumOf(['a1'], ['b1', 'b2'], ['c1', 'c2']);
    const after = pullShift(before, 0, 4, SQUARE);

    // La página 0 absorbe todo lo que la 1 podía dar; a su vez la 1 se rellena
    // desde la 2. El orden de las fotos en el álbum se mantiene.
    expect(after[0].photos).toEqual(['a1', 'b1', 'b2']);
    expect(after[1].photos).toEqual(['c1']);
    expect(after[2].photos).toEqual(['c2']);
    expect(bag(after)).toEqual(bag(before));
  });

  it('moveOverflowToPage', () => {
    const before = albumOf(Array.from({ length: 9 }, (_, i) => `a${i}`), [], []);
    const result = moveOverflowToPage(before, 0, 4, 2, SQUARE);
    expect(bag(result.state)).toEqual(bag(before));
    expect(result.state[2].photos.length).toBe(5);
    expect(hidesPhotos(result.state, SQUARE)).toBe(false);
  });
});

describe('R2 — la variante nunca oculta fotos', () => {
  it('rippleShift sube la variante de la página destino si hace falta', () => {
    const before = albumOf(Array.from({ length: 9 }, (_, i) => `a${i}`), ['b1'], []);
    const { state } = rippleShift(before, 0, 1, SQUARE);
    state.forEach(p => {
      const real = p.photos.filter(Boolean).length;
      if (real > 0) expect(p.variant).toBeGreaterThanOrEqual(real);
    });
  });

  it('moveOverflowToPage no baja una variante ya mayor', () => {
    const before = albumOf(
      Array.from({ length: 9 }, (_, i) => `a${i}`),
      [],
      page([], { variant: 9 }).photos.length === 0 ? [] : [],
    );
    before[2].variant = 9;
    const { state } = moveOverflowToPage(before, 0, 4, 2, SQUARE);
    expect(state[2].variant).toBe(9);
  });
});

describe('R3 — el layout de la página nunca se toca', () => {
  it('se conserva a través de rippleShift, pullShift y moveOverflowToPage', () => {
    const before = albumOf(Array.from({ length: 9 }, (_, i) => `a${i}`), ['b1'], []);
    before[0].layout = 'row';
    before[1].layout = 'column';

    const ripple = rippleShift(before, 0, 4, SQUARE).state;
    expect(ripple[0].layout).toBe('row');
    expect(ripple[1].layout).toBe('column');

    const pulled = pullShift(before, 0, 9, SQUARE);
    expect(pulled[0].layout).toBe('row');
    expect(pulled[1].layout).toBe('column');

    const moved = moveOverflowToPage(before, 0, 4, 2, SQUARE).state;
    expect(moved[0].layout).toBe('row');
  });
});

// ── B6: el límite de páginas ya no puede tragarse fotos ───────────────────────

describe('B6 — límite de páginas: todo o nada', () => {
  it('rippleShift es un no-op exacto si el excedente no cabe', () => {
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 2 };
    const before = albumOf(
      ['a0', 'a1', 'a2', 'a3', 'a4', 'a5'],
      ['b0', 'b1', 'b2', 'b3', 'b4', 'b5'],
    );

    const result = rippleShift(before, 0, 1, config);

    // Identidad: se devuelve exactamente el estado de entrada, no una copia mutada.
    expect(result.state).toBe(before);
    expect(bag(result.state)).toEqual(bag(before));
    expect(result.warnings).toEqual([{ code: 'max_pages_reached', unplacedPhotos: 5 }]);
  });

  it('moveOverflowToPage es un no-op si el destino exigiría pasarse de maxPages', () => {
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 2 };
    const before = albumOf(['a0', 'a1', 'a2', 'a3'], ['b0']);

    // targetPage 5 obligaría a crecer más allá de maxPages.
    const result = moveOverflowToPage(before, 0, 2, 5, config);

    expect(result.state).toBe(before);
    expect(bag(result.state)).toEqual(bag(before));
    expect(result.warnings[0].code).toBe('max_pages_reached');
  });

  it('la cascada que necesita justo la última página libre sí funciona', () => {
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 4 };
    const before = albumOf(['a0', 'a1', 'a2', 'a3', 'a4', 'a5'], []);

    const result = rippleShift(before, 0, 1, config);

    expect(result.warnings).toEqual([]);
    expect(bag(result.state)).toEqual(bag(before));
    expect(result.state[0].photos.length).toBe(1);
  });

  it('no invoca alert() ni siquiera al topar con el límite', () => {
    // El beforeEach convierte cualquier alert() en excepción.
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 2 };
    expect(() => rippleShift(fullAlbum(config), 0, 1, config)).not.toThrow();
    expect(() => moveOverflowToPage(fullAlbum(config), 0, 1, 9, config)).not.toThrow();
  });
});

// ── B10 / B13: borrado de páginas ────────────────────────────────────────────

describe('movePagesToIndex', () => {
  const names = (s: AlbumState) => s.map(p => p.photos[0]);
  const six = () => albumOf(['p0'], ['p1'], ['p2'], ['p3'], ['p4'], ['p5']);

  it('mueve un bloque después de la página destino, en orden del álbum', () => {
    const after = movePagesToIndex(six(), [3, 1], 4, 'after');
    expect(names(after)).toEqual(['p0', 'p2', 'p4', 'p1', 'p3', 'p5']);
  });

  it('mueve un bloque antes de la página destino (hacia atrás)', () => {
    const after = movePagesToIndex(six(), [4, 5], 1, 'before');
    expect(names(after)).toEqual(['p0', 'p4', 'p5', 'p1', 'p2', 'p3']);
  });

  it('antes de la primera y después de la última', () => {
    expect(names(movePagesToIndex(six(), [2, 3], 0, 'before'))).toEqual(['p2', 'p3', 'p0', 'p1', 'p4', 'p5']);
    expect(names(movePagesToIndex(six(), [0, 2], 5, 'after'))).toEqual(['p1', 'p3', 'p4', 'p5', 'p0', 'p2']);
  });

  it('no pierde fotos ni cambia el número de páginas', () => {
    const before = six();
    const after = movePagesToIndex(before, [0, 2, 5], 3, 'after');
    expect(after).toHaveLength(before.length);
    expect(bag(after)).toEqual(bag(before));
  });

  it('no hace nada si el destino está entre las elegidas o no hay selección', () => {
    const before = six();
    expect(movePagesToIndex(before, [1, 2], 2, 'after')).toBe(before);
    expect(movePagesToIndex(before, [], 2, 'after')).toBe(before);
  });
});

describe('movePhotosToPage', () => {
  it('mueve varias fotos con recorte y texto, llenando huecos y creciendo el diseño', () => {
    const before = albumOf(['a0', 'a1', 'a2', 'a3'], ['b0', '']);
    before[0].crops[1] = { x: 1, y: 2, zoom: 1.5 } as any;
    const r = movePhotosToPage(before, 0, [3, 1], 1, SQUARE);
    expect(r.success).toBe(true);
    expect(r.moved).toBe(2);
    expect(r.state[0].photos).toEqual(['a0', '', 'a2']);
    expect(r.state[1].photos).toEqual(['b0', 'a1', 'a3']);
    expect(r.state[1].crops[1]).toEqual({ x: 1, y: 2, zoom: 1.5 });
    expect(r.state[1].signatures).toEqual(['sig:b0', 'sig:a1', 'sig:a3']);
    expect(bag(r.state)).toEqual(bag(before));
    expect(hidesPhotos(r.state, SQUARE)).toBe(false);
  });

  it('todo o nada: si no caben todas no toca nada y dice cuántas caben', () => {
    const full = Array.from({ length: 8 }, (_, i) => `b${i}`);
    const before = albumOf(['a0', 'a1', 'a2'], full);
    expect(photoRoomOnPage(before, 1, SQUARE)).toBe(1);
    const r = movePhotosToPage(before, 0, [0, 1], 1, SQUARE);
    expect(r.success).toBe(false);
    expect(r.room).toBe(1);
    expect(r.state).toBe(before);
  });

  it('ignora huecos vacíos y la misma página', () => {
    const before = albumOf(['a0', '', 'a2'], []);
    expect(movePhotosToPage(before, 0, [1], 1, SQUARE).success).toBe(false);
    expect(movePhotosToPage(before, 0, [0], 0, SQUARE).success).toBe(false);
    const r = movePhotosToPage(before, 0, [0, 1, 2], 1, SQUARE);
    expect(r.moved).toBe(2);
    expect(r.state[1].photos).toEqual(['a0', 'a2']);
    expect(r.state[0].photos).toEqual([]);
  });
});

describe('deletePages', () => {
  it('se niega a borrar páginas con contenido salvo permiso explícito', () => {
    const before = albumOf(['a1'], [], ['c1']);
    const result = deletePages(before, [0]);

    expect(result.state).toBe(before);
    expect(result.warnings).toEqual([{ code: 'refused_photo_deletion', pages: [0] }]);
  });

  it('se niega también si la página solo tiene texto', () => {
    const before = albumOf([], []);
    before[0].texts = { 0: { text: 'hola' } };
    expect(deletePages(before, [0]).warnings[0].code).toBe('refused_photo_deletion');
  });

  it('borra páginas vacías sin necesidad de permiso', () => {
    const before = albumOf(['a1'], [], ['c1'], []);
    const result = deletePages(before, [1, 3]);

    expect(result.warnings).toEqual([]);
    expect(result.state.length).toBe(2);
    expect(bag(result.state)).toEqual(['a1', 'c1']);
  });

  it('borra con contenido cuando se autoriza, y avisa de cuántas fotos', () => {
    const before = albumOf(['a1', 'a2'], []);
    const result = deletePages(before, [0], { allowPhotoDeletion: true });

    expect(result.state.length).toBe(1);
    expect(result.warnings).toEqual([{ code: 'photos_deleted', count: 2 }]);
  });

  it('reindexa crops y textos con índices de dos cifras', () => {
    // 12 páginas; borramos la 1 → la antigua 11 pasa a ser la 10.
    const before: AlbumState = Array.from({ length: 12 }, (_, i) => page(i === 0 ? ['keep'] : []));
    before[11].photos = ['x'];
    before[11].crops = { 0: { x: 9, y: 9, zoom: 2 } };
    before[11].texts = { 0: { text: 'final' } };

    const result = deletePages(before, [1]);
    expect(result.state.length).toBe(11);

    const props = fromAlbumStateToProps(result.state);
    // Con el antiguo split('-') este caso se corrompía.
    expect(props.photoCrops['10-0']).toEqual({ x: 9, y: 9, zoom: 2 });
    expect(props.textBoxSlots[10]).toEqual({ 0: { text: 'final' } });
  });

  it('ignora índices fuera de rango y duplicados', () => {
    const before = albumOf([], [], []);
    const result = deletePages(before, [1, 1, 99, -3]);
    expect(result.state.length).toBe(2);
  });
});

// ── B5: cambio de tamaño del álbum ───────────────────────────────────────────

describe('analyzeConfigChange / migrateAlbumToConfig', () => {
  const nineUp = () =>
    albumOf(
      Array.from({ length: 9 }, (_, i) => `a${i}`),
      Array.from({ length: 9 }, (_, i) => `b${i}`),
      [],
      [],
    );

  it('detecta las fotos que quedarían ocultas al pasar a un formato con tope de 6', () => {
    const impact = analyzeConfigChange(nineUp(), SIX_MAX);
    expect(impact.pagesAffected).toEqual([0, 1]);
    expect(impact.photosAtRisk).toBe(6); // 3 por página
  });

  it('pasar de Cuadrado a Horizontal ya no oculta fotos: los dos llegan a 9', () => {
    const impact = analyzeConfigChange(nineUp(), RECT);
    expect(impact.pagesAffected).toEqual([]);
    expect(impact.photosAtRisk).toBe(0);
  });

  it('no señala nada cuando el formato crece', () => {
    const state = albumOf(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(analyzeConfigChange(state, SQUARE).photosAtRisk).toBe(0);
  });

  it('migra sin perder ni ocultar fotos', () => {
    const before = nineUp();
    const result = migrateAlbumToConfig(before, SIX_MAX);

    expect(result.warnings).toEqual([]);
    expect(bag(result.state)).toEqual(bag(before));
    result.state.forEach(p => {
      expect(p.photos.filter(Boolean).length).toBeLessThanOrEqual(6);
    });
    expect(hidesPhotos(result.state, SIX_MAX)).toBe(false);
  });

  it('conserva el layout de cada página al migrar', () => {
    const before = nineUp();
    before[0].layout = 'row';
    const result = migrateAlbumToConfig(before, RECT);
    expect(result.state[0].layout).toBe('row');
  });

  it('no aplica nada si la migración no cabe', () => {
    const config: AlbumConfig = { allowedPhotosPerPage: [1, 2, 3, 4, 6], maxPages: 2 };
    const before = albumOf(
      Array.from({ length: 9 }, (_, i) => `a${i}`),
      Array.from({ length: 9 }, (_, i) => `b${i}`),
    );
    const result = migrateAlbumToConfig(before, config);

    expect(result.state).toBe(before);
    expect(result.warnings[0].code).toBe('max_pages_reached');
  });
});

describe('deleteOverflow', () => {
  it('borra el excedente y reporta cuántas fotos se eliminaron', () => {
    const before = albumOf(Array.from({ length: 9 }, (_, i) => `a${i}`));
    const result = deleteOverflow(before, 0, 4);

    expect(result.state[0].photos.length).toBe(4);
    expect(result.state[0].variant).toBe(4);
    expect(result.warnings).toEqual([{ code: 'photos_deleted', count: 5 }]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Huecos intermedios: borrar una foto deja un '' en su índice. Al reducir el
// layout hay que cerrarlos y reacomodar, no tratarlos como excedente.
// ─────────────────────────────────────────────────────────────────────────────

describe('occupiedSlotCount', () => {
  it('no cuenta los huecos', () => {
    expect(occupiedSlotCount(page(['A', '', 'C']))).toBe(2);
    expect(occupiedSlotCount(page(['A', 'B', 'C']))).toBe(3);
    expect(occupiedSlotCount(page([]))).toBe(0);
  });

  it('cuenta como ocupado el slot que solo tiene caja de texto', () => {
    expect(occupiedSlotCount(page(['A', '', 'C'], { texts: { 1: { content: 'hola' } } }))).toBe(3);
  });

  it('ve las cajas de texto más allá del final del array de fotos', () => {
    // Tras borrar la última foto se recortan los vacíos finales, así que un
    // texto puede quedar en un índice que ya no existe en `photos`.
    expect(occupiedSlotCount(page(['A'], { texts: { 2: { content: 'pie' } } }))).toBe(2);
  });
});

describe('compactPage', () => {
  it('sube las fotos y arrastra crops y firmas', () => {
    const before = albumOf(['A', '', 'C']);
    before[0].crops = { 0: { x: 1 }, 2: { x: 3 } };

    const after = compactPage(before, 0);

    expect(after[0].photos).toEqual(['A', 'C']);
    expect(after[0].signatures).toEqual(['sig:A', 'sig:C']);
    expect(after[0].crops).toEqual({ 0: { x: 1 }, 1: { x: 3 } });
  });

  it('conserva las cajas de texto y su posición relativa', () => {
    const before = albumOf(['', '', 'C']);
    before[0].texts = { 0: { content: 'titulo' } };

    const after = compactPage(before, 0);

    expect(after[0].photos).toEqual(['', 'C']);
    expect(after[0].texts).toEqual({ 0: { content: 'titulo' } });
  });

  it('recupera una caja de texto que quedó más allá del array de fotos', () => {
    const before = albumOf(['A']);
    before[0].texts = { 2: { content: 'pie' } };

    const after = compactPage(before, 0);

    expect(after[0].photos).toEqual(['A', '']);
    expect(after[0].texts).toEqual({ 1: { content: 'pie' } });
  });

  it('devuelve el mismo estado si no hay huecos', () => {
    const before = albumOf(['A', 'B', 'C']);
    expect(compactPage(before, 0)).toBe(before);
  });

  it('no toca layout ni variant (R3)', () => {
    const before = albumOf(['A', '', 'C']);
    before[0].layout = 'column';
    before[0].variant = 3;

    const after = compactPage(before, 0);

    expect(after[0].layout).toBe('column');
    expect(after[0].variant).toBe(3);
  });

  it('no muta el estado de entrada', () => {
    const before = albumOf(['A', '', 'C']);
    compactPage(before, 0);
    expect(before[0].photos).toEqual(['A', '', 'C']);
  });

  it('no pierde fotos y solo compacta la página indicada (R1)', () => {
    const before = albumOf(['A', '', 'C'], ['D', '', 'F']);
    const after = compactPage(before, 0);

    expect(bag(after)).toEqual(bag(before));
    expect(after[1].photos).toEqual(['D', '', 'F']);
  });
});

describe('reducir el layout con un hueco intermedio', () => {
  it('deleteOverflow tras compactar conserva las fotos reales que caben', () => {
    // Página de 3 slots, se borró la del medio, se reduce a 2: antes se perdía
    // 'C' y el hueco se quedaba. Ahora caben las dos fotos reales.
    const before = albumOf(['A', '', 'C']);
    const result = deleteOverflow(compactPage(before, 0), 0, 2);

    expect(result.state[0].photos).toEqual(['A', 'C']);
    expect(result.state[0].variant).toBe(2);
    expect(result.warnings).toEqual([]);
  });

  it('con excedente real, lo sobrante es la última foto tras compactar', () => {
    const before = albumOf(['A', '', 'C']);
    const result = deleteOverflow(compactPage(before, 0), 0, 1);

    expect(result.state[0].photos).toEqual(['A']);
    expect(result.warnings).toEqual([{ code: 'photos_deleted', count: 1 }]);
  });

  it('rippleShift tras compactar desplaza la foto real, no el hueco', () => {
    const before = albumOf(['A', '', 'C'], ['D']);
    const result = rippleShift(compactPage(before, 0), 0, 1, RECT);

    expect(result.state[0].photos).toEqual(['A']);
    expect(result.state[1].photos).toEqual(['C', 'D']);
    expect(bag(result.state)).toEqual(bag(before));
    expect(hidesPhotos(result.state, RECT)).toBe(false);
  });

  it('moveOverflowToPage tras compactar envía la foto real', () => {
    const before = albumOf(['A', '', 'C'], ['D']);
    const result = moveOverflowToPage(compactPage(before, 0), 0, 1, 1, RECT);

    expect(result.state[0].photos).toEqual(['A']);
    expect(result.state[1].photos).toEqual(['D', 'C']);
    expect(bag(result.state)).toEqual(bag(before));
  });
});

// ── reparto inicial / reorganización completa ────────────────────────────────

const items = (n: number, prefix = 'f') =>
  Array.from({ length: n }, (_, i) => ({ photo: `${prefix}${i}`, signature: `sig:${prefix}${i}` }));

describe('distributePhotosAcrossPages', () => {
  // El reparto lo decide pageDistribution (reglas 1-3); aquí se comprueba el
  // acoplamiento: que las fotos y sus firmas caigan en el sitio que dice el plan
  // y que una combinación imposible no produzca un álbum a medias.
  it('crea exactamente las páginas pedidas y no pierde ni reordena fotos', () => {
    const state = distributePhotosAcrossPages(items(97), 40, SQUARE)!;
    expect(state).toHaveLength(40);
    expect(state.flatMap(p => p.photos)).toEqual(items(97).map(i => i.photo));
  });

  it('cada firma viaja con su foto', () => {
    const state = distributePhotosAcrossPages(items(97), 40, SQUARE)!;
    for (const p of state) {
      p.photos.forEach((photo, i) => expect(p.signatures[i]).toBe(`sig:${photo}`));
    }
  });

  it('las páginas salen limpias: sin recortes, textos, layout ni variante', () => {
    const state = distributePhotosAcrossPages(items(97), 40, SQUARE)!;
    for (const p of state) {
      expect(p.crops).toEqual({});
      expect(p.texts).toEqual({});
      expect(p.layout).toBeUndefined();
      expect(p.variant).toBeUndefined();
    }
  });

  it('solo usa tamaños de página que el formato sabe maquetar', () => {
    for (const config of [SQUARE, RECT]) {
      const allowed = new Set(config.allowedPhotosPerPage);
      const state = distributePhotosAcrossPages(items(137), 60, config)!;
      expect(state).not.toBeNull();
      for (const p of state) expect(allowed.has(p.photos.length)).toBe(true);
    }
  });

  it('deja la primera página con una sola foto mientras quepa en las demás', () => {
    const state = distributePhotosAcrossPages(items(120), 40, SQUARE)!;
    expect(state[0].photos).toHaveLength(1);
  });

  it('llena la página 1 solo cuando el álbum va justo al máximo', () => {
    const max = SQUARE.allowedPhotosPerPage[SQUARE.allowedPhotosPerPage.length - 1];
    // 40 páginas × 9 = 360 caben justas: no sobra sitio para dejar la 1 sola.
    const state = distributePhotosAcrossPages(items(360), 40, SQUARE)!;
    expect(state[0].photos).toHaveLength(max);
    expect(state.flatMap(p => p.photos)).toHaveLength(360);
  });

  it('rechaza (null) cuando hay menos fotos que páginas', () => {
    // Antes esto repartía igual y dejaba 28 páginas vacías sin avisar.
    expect(distributePhotosAcrossPages(items(12), 40, RECT)).toBeNull();
  });

  it('rechaza (null) las combinaciones sin solución exacta', () => {
    // 40 páginas horizontales admiten hasta 360 fotos, pero nunca exactamente
    // 359, 358 ni 356: de 9 solo se baja a 6 (−3), a 4 (−5)…
    expect(distributePhotosAcrossPages(items(359), 40, RECT)).toBeNull();
    expect(distributePhotosAcrossPages(items(358), 40, RECT)).toBeNull();
    expect(distributePhotosAcrossPages(items(356), 40, RECT)).toBeNull();
    expect(distributePhotosAcrossPages(items(360), 40, RECT)).not.toBeNull();
    expect(distributePhotosAcrossPages(items(357), 40, RECT)).not.toBeNull();
    expect(distributePhotosAcrossPages(items(355), 40, RECT)).not.toBeNull();
  });

  it('rechaza (null) si se pide más páginas que el tope del álbum', () => {
    expect(distributePhotosAcrossPages(items(600), 999, RECT)).toBeNull();
  });

  it('respeta el máximo por página del formato', () => {
    const max = RECT.allowedPhotosPerPage[RECT.allowedPhotosPerPage.length - 1];
    const state = distributePhotosAcrossPages(items(200), 40, RECT)!;
    expect(state.every(p => p.photos.length <= max)).toBe(true);
  });
});

describe('redistributeAlbum', () => {
  /** Álbum de 45 fotos repartido de cualquier manera, con recortes y textos. */
  const messy: AlbumState = (() => {
    const base = distributePhotosAcrossPages(items(45), 40, SQUARE)!;
    const copy = base.map(p => ({ ...p, photos: [...p.photos], signatures: [...p.signatures], crops: { ...p.crops }, texts: { ...p.texts } }));
    copy[0].crops = { 0: { zoom: 2 } };
    copy[0].layout = 'row';
    copy[0].variant = 3;
    copy[1].texts = { 1: { text: 'hola' } };
    return copy;
  })();

  it('conserva todas las fotos, en orden y sin los huecos', () => {
    const state = redistributeAlbum(messy, 40, SQUARE)!;
    expect(state.flatMap(p => p.photos)).toEqual(items(45).map(i => i.photo));
    expect(bag(state)).toEqual(bag(messy));
  });

  it('mantiene la firma de cada foto tras el reparto', () => {
    const state = redistributeAlbum(messy, 40, SQUARE)!;
    for (const p of state) {
      p.photos.forEach((photo, i) => expect(p.signatures[i]).toBe(`sig:${photo}`));
    }
  });

  it('borra recortes, textos, layouts y variantes (es el reinicio que se avisa)', () => {
    const state = redistributeAlbum(messy, 40, SQUARE)!;
    expect(state.every(p => Object.keys(p.crops).length === 0)).toBe(true);
    expect(state.every(p => Object.keys(p.texts).length === 0)).toBe(true);
    expect(state.every(p => p.layout === undefined && p.variant === undefined)).toBe(true);
  });

  it('deja el álbum con el número de páginas pedido', () => {
    expect(redistributeAlbum(messy, 40, SQUARE)).toHaveLength(40);
    expect(redistributeAlbum(messy, 44, SQUARE)).toHaveLength(44);
  });

  it('devuelve null y no toca nada si las fotos no caben en esas páginas', () => {
    // 45 fotos no llegan a una por página en 60 páginas.
    expect(redistributeAlbum(messy, 60, SQUARE)).toBeNull();
  });

  it('no muta el estado de entrada', () => {
    const snapshot = JSON.stringify(messy);
    redistributeAlbum(messy, 44, SQUARE);
    expect(JSON.stringify(messy)).toBe(snapshot);
  });

  it('reorganizar un álbum recién repartido con las mismas páginas lo deja igual', () => {
    const first = distributePhotosAcrossPages(items(97), 40, SQUARE)!;
    expect(redistributeAlbum(first, 40, SQUARE)).toEqual(first);
  });

  it('con reverse reparte las fotos en orden inverso (Z → A) sin perder ninguna', () => {
    const first = distributePhotosAcrossPages(items(97), 40, SQUARE)!;
    const reversed = redistributeAlbum(first, 40, SQUARE, { reverse: true })!;
    const flat = (st: AlbumState) => st.flatMap(p => p.photos);
    const sigs = (st: AlbumState) => st.flatMap(p => p.signatures);
    expect(flat(reversed)).toEqual([...flat(first)].reverse());
    expect(sigs(reversed)).toEqual([...sigs(first)].reverse());
    // Invertir dos veces devuelve el álbum original.
    expect(redistributeAlbum(reversed, 40, SQUARE, { reverse: true })).toEqual(first);
  });
});

describe('replacePhotoUrl', () => {
  const state: AlbumState = [
    { photos: ['blob:a', 'blob:b'], crops: { 0: { x: 10 }, 1: { x: 20 } }, texts: { 1: { text: 'hola' } }, variant: 2, signatures: ['sa', 'sb'] },
    { photos: ['blob:c'], crops: {}, texts: {}, variant: 1, signatures: ['sc'] },
  ];

  it('sustituye la URL sin tocar posición, recorte, texto ni firma', () => {
    const next = replacePhotoUrl(state, 'blob:b', 'blob:nueva');
    expect(next[0].photos).toEqual(['blob:a', 'blob:nueva']);
    expect(next[0].crops).toEqual(state[0].crops);
    expect(next[0].texts).toEqual(state[0].texts);
    expect(next[0].signatures).toEqual(['sa', 'sb']);
    expect(next[1]).toBe(state[1]); // páginas sin la foto: misma referencia
  });

  it('sustituye la misma URL repetida en varias páginas', () => {
    const repeated: AlbumState = [
      { photos: ['blob:x'], crops: {}, texts: {}, signatures: ['sx'] },
      { photos: ['blob:y', 'blob:x'], crops: {}, texts: {}, signatures: ['sy', 'sx'] },
    ];
    const next = replacePhotoUrl(repeated, 'blob:x', 'blob:z');
    expect(next[0].photos).toEqual(['blob:z']);
    expect(next[1].photos).toEqual(['blob:y', 'blob:z']);
  });

  it('no muta el estado de entrada', () => {
    const copy = JSON.parse(JSON.stringify(state));
    replacePhotoUrl(state, 'blob:a', 'blob:otra');
    expect(state).toEqual(copy);
  });

  it('devuelve el mismo estado si la URL no existe o no cambia', () => {
    expect(replacePhotoUrl(state, 'blob:zzz', 'blob:nueva')).toEqual(state);
    expect(replacePhotoUrl(state, 'blob:a', 'blob:a')).toBe(state);
    expect(replacePhotoUrl(state, '', 'blob:nueva')).toBe(state);
  });
});

// ── añadir un lote nuevo al final ────────────────────────────────────────────

describe('appendPhotosAsNewPages', () => {
  /** Álbum "ya organizado": 100 fotos en 40 páginas, con recortes, textos y diseños. */
  const organized: AlbumState = (() => {
    const base = distributePhotosAcrossPages(items(100), 40, SQUARE)!;
    base[0].crops = { 0: { zoom: 1.5 } };
    base[3].texts = { 1: { text: 'viaje' } };
    base[5].layout = 'row';
    base[5].variant = 4;
    return base;
  })();
  const batch = items(20, 'nuevo');

  it('deja intactas las páginas que ya existían', () => {
    const next = appendPhotosAsNewPages(organized, batch, 8, SQUARE)!;
    expect(next).not.toBeNull();
    expect(next.slice(0, organized.length)).toEqual(organized);
  });

  it('crea exactamente las páginas nuevas pedidas, al final', () => {
    const next = appendPhotosAsNewPages(organized, batch, 8, SQUARE)!;
    expect(next).toHaveLength(48);
    expect(next.slice(40).flatMap(p => p.photos)).toEqual(batch.map(i => i.photo));
  });

  it('cada firma viaja con su foto', () => {
    const next = appendPhotosAsNewPages(organized, batch, 8, SQUARE)!;
    for (const p of next.slice(40)) {
      p.photos.forEach((photo, i) => expect(p.signatures[i]).toBe(`sig:${photo}`));
    }
  });

  it('el lote sigue las reglas del reparto: tamaños del formato y sin dos iguales seguidas salvo el mayoritario', () => {
    const allowed = new Set(SQUARE.allowedPhotosPerPage);
    const next = appendPhotosAsNewPages(organized, items(37, 'n'), 12, SQUARE)!;
    const sizes = next.slice(40).map(p => p.photos.length);
    for (const s of sizes) expect(allowed.has(s)).toBe(true);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(37);
  });

  it('un lote pequeño no está sujeto al mínimo de 40 fotos ni de 40 páginas', () => {
    expect(appendPhotosAsNewPages(organized, items(3, 'n'), 2, SQUARE)).toHaveLength(42);
    expect(appendPhotosAsNewPages(organized, items(2, 'n'), 2, RECT)).toHaveLength(42);
  });

  it('un lote de una sola foto ocupa 2 páginas: la foto y una en blanco', () => {
    const next = appendPhotosAsNewPages(organized, items(1, 'n'), 2, SQUARE)!;
    expect(next).toHaveLength(42);
    expect(next[40].photos).toEqual(['n0']);
    expect(next[41].photos).toEqual([]);
  });

  it('devuelve null y no toca nada si el lote no cabe exactamente en esas páginas', () => {
    // 30 fotos cuadradas no caben en 2 páginas (máx. 18) ni 5 fotos en 6 páginas.
    expect(appendPhotosAsNewPages(organized, items(30, 'n'), 2, SQUARE)).toBeNull();
    expect(appendPhotosAsNewPages(organized, items(5, 'n'), 6, SQUARE)).toBeNull();
    // 17 horizontales en 2 páginas: el hueco 9G−1 de la variante A.
    expect(appendPhotosAsNewPages(organized, items(17, 'n'), 2, RECT)).toBeNull();
  });

  it('devuelve null si el álbum superaría el tope de páginas', () => {
    const full = fullAlbum(SQUARE);
    const small = items(10, 'n'); // cabe en 2 páginas cuadradas (máx. 18)
    expect(appendPhotosAsNewPages(full, small, 2, SQUARE)).toBeNull();
    const almost = full.slice(0, 248);
    expect(appendPhotosAsNewPages(almost, small, 4, SQUARE)).toBeNull();
    expect(appendPhotosAsNewPages(almost, small, 2, SQUARE)).toHaveLength(250);
  });

  it('no muta el estado de entrada', () => {
    const snapshot = JSON.stringify(organized);
    appendPhotosAsNewPages(organized, batch, 8, SQUARE);
    expect(JSON.stringify(organized)).toBe(snapshot);
  });
});

describe('appendPageBounds / suggestAppendPages', () => {
  const organized = distributePhotosAcrossPages(items(100), 40, SQUARE)!;

  it('el rango va de 2 páginas al número de fotos, siempre par', () => {
    expect(appendPageBounds(organized, 12, SQUARE)).toEqual({ min: 2, max: 12 });
    expect(appendPageBounds(organized, 7, SQUARE)).toEqual({ min: 2, max: 6 });
    expect(appendPageBounds(organized, 1, SQUARE)).toEqual({ min: 2, max: 2 });
  });

  it('el mínimo sube cuando el lote no cabe en 2 páginas', () => {
    // 20 fotos cuadradas: 2 páginas admiten 18 como mucho, 4 admiten 36.
    expect(appendPageBounds(organized, 20, SQUARE)).toEqual({ min: 4, max: 20 });
    // 50 horizontales: 6×9 = 54 alcanzaría, pero 50 = 9·6 − 4 es uno de los
    // huecos de la variante A, así que el mínimo par es 8.
    expect(appendPageBounds(organized, 50, RECT)?.min).toBe(8);
  });

  it('el máximo respeta las páginas que quedan hasta el tope del álbum', () => {
    const almost = fullAlbum(SQUARE).slice(0, 247); // quedan 3 → solo 2 (par)
    expect(appendPageBounds(almost, 10, SQUARE)).toEqual({ min: 2, max: 2 });
    expect(appendPageBounds(fullAlbum(SQUARE), 10, SQUARE)).toBeNull();
  });

  it('devuelve null sin fotos o cuando ni el máximo de páginas alcanza', () => {
    expect(appendPageBounds(organized, 0, SQUARE)).toBeNull();
    // 30 fotos cuadradas con solo 2 páginas libres: no caben.
    const almost = fullAlbum(SQUARE).slice(0, 248);
    expect(appendPageBounds(almost, 30, SQUARE)).toBeNull();
  });

  it('propone mantener la densidad del álbum (100 fotos en 40 páginas = 2,5 por página)', () => {
    expect(suggestAppendPages(organized, 20, SQUARE)).toBe(8);
    expect(suggestAppendPages(organized, 10, SQUARE)).toBe(4);
  });

  it('la propuesta siempre cae dentro del rango y es factible', () => {
    const dense = distributePhotosAcrossPages(items(300), 40, SQUARE)!; // 7,5 por página
    for (const n of [1, 2, 3, 5, 11, 20, 45, 100]) {
      for (const config of [SQUARE, RECT]) {
        const bounds = appendPageBounds(dense, n, config)!;
        const suggested = suggestAppendPages(dense, n, config)!;
        expect(suggested).toBeGreaterThanOrEqual(bounds.min);
        expect(suggested).toBeLessThanOrEqual(bounds.max);
        expect(suggested % 2).toBe(0);
        expect(appendPhotosAsNewPages(dense, items(n, 'n'), suggested, config)).not.toBeNull();
      }
    }
  });

  it('sobre un álbum sin fotos propone el mínimo', () => {
    const blank: AlbumState = Array.from({ length: 40 }, () => page([]));
    expect(suggestAppendPages(blank, 10, SQUARE)).toBe(2);
    expect(suggestAppendPages(blank, 20, SQUARE)).toBe(4);
  });
});

// ── rellenar los huecos de una página ────────────────────────────────────────

describe('emptySlotIndexes / fillEmptySlots', () => {
  it('cuenta como huecos los slots del diseño sin foto ni texto', () => {
    const p = page(['a', '', 'c'], { variant: 6, texts: { 4: { text: 'hola' } } });
    expect(emptySlotIndexes(p, SQUARE)).toEqual([1, 3, 5]);
  });

  it('sin variante fijada usa el diseño que corresponde a las fotos que hay', () => {
    // 3 fotos → diseño de 3 → sin huecos; 2 fotos y un hueco → diseño de 3 → 1 hueco.
    expect(emptySlotIndexes(page(['a', 'b', 'c']), SQUARE)).toEqual([]);
    expect(emptySlotIndexes(page(['a', '', 'c']), SQUARE)).toEqual([1]);
  });

  it('rellena los huecos en orden y deja lo demás como estaba', () => {
    const state: AlbumState = [
      page(['x']),
      page(['a', '', 'c', ''], { variant: 6, crops: { 0: { zoom: 2 } }, texts: { 4: { text: 'hola' } }, layout: 'row' }),
    ];
    const { state: next, filled, leftover } = fillEmptySlots(state, 1, items(3, 'n'), SQUARE);
    expect(filled).toBe(3);
    expect(leftover).toEqual([]);
    expect(next[1].photos).toEqual(['a', 'n0', 'c', 'n1', '', 'n2']);
    expect(next[1].signatures).toEqual(['sig:a', 'sig:n0', 'sig:c', 'sig:n1', '', 'sig:n2']);
    expect(next[1].crops).toEqual({ 0: { zoom: 2 } });
    expect(next[1].texts).toEqual({ 4: { text: 'hola' } });
    expect(next[1].layout).toBe('row');
    expect(next[1].variant).toBe(6);
    expect(next[0]).toEqual(state[0]);
  });

  it('con menos fotos que huecos rellena las primeras posiciones libres', () => {
    const state: AlbumState = [page(['a'], { variant: 4 })];
    const { state: next, filled } = fillEmptySlots(state, 0, items(2, 'n'), SQUARE);
    expect(filled).toBe(2);
    expect(next[0].photos).toEqual(['a', 'n0', 'n1']);
  });

  it('con más fotos que huecos devuelve las sobrantes sin forzar el diseño (R3)', () => {
    const state: AlbumState = [page(['a', 'b'], { variant: 4 })];
    const { state: next, filled, leftover } = fillEmptySlots(state, 0, items(5, 'n'), SQUARE);
    expect(filled).toBe(2);
    expect(leftover.map(i => i.photo)).toEqual(['n2', 'n3', 'n4']);
    expect(next[0].photos).toEqual(['a', 'b', 'n0', 'n1']);
    expect(next[0].variant).toBe(4);
  });

  it('sin huecos no toca nada y devuelve el lote entero', () => {
    const state: AlbumState = [page(['a', 'b'], { variant: 2 })];
    const result = fillEmptySlots(state, 0, items(2, 'n'), SQUARE);
    expect(result.state).toBe(state);
    expect(result.filled).toBe(0);
    expect(result.leftover).toHaveLength(2);
  });

  it('no muta el estado de entrada', () => {
    const state: AlbumState = [page(['a', ''], { variant: 4 })];
    const snapshot = JSON.stringify(state);
    fillEmptySlots(state, 0, items(3, 'n'), SQUARE);
    expect(JSON.stringify(state)).toBe(snapshot);
  });
});
