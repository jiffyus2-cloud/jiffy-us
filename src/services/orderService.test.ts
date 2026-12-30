import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// orderService importa ../lib/firebase (que inicializa la app real con las
// variables VITE_*) y los SDK de Firestore/Storage. Aquí solo probamos los
// helpers puros, así que stubbeamos las tres cosas: los tests no deben tocar red
// ni necesitar credenciales.
vi.mock('../lib/firebase', () => ({ db: {}, storage: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), query: vi.fn(), where: vi.fn(), orderBy: vi.fn(),
  getDocs: vi.fn(), doc: vi.fn(), getDoc: vi.fn(), updateDoc: vi.fn(),
  setDoc: vi.fn(), deleteDoc: vi.fn(),
}));
vi.mock('firebase/storage', () => ({
  ref: vi.fn(), uploadString: vi.fn(), getDownloadURL: vi.fn(), uploadBytesResumable: vi.fn(), getMetadata: vi.fn(),
}));

import {
  sanitizeForFirestore,
  countAlbumPhotos,
  countPersistedPhotos,
  assertNoLocalUrls,
  SCHEMA_VERSION,
  isLegacyOrder,
  createCustomAlbumOrder,
  buildLoosePhotos,
  buildAlbumPages,
  PhotoLossError,
  runWithConcurrency,
  resolveProductString,
  updateOrderDesign,
  createDraftOrder,
  PageCountChangedError,
  updateOrderStatus,
  returnOrderToPaid,
  OrderNotInProductionError,
  type UploadContext,
} from './orderService';
import { SaveCancelledError } from '../app/utils/saveQueue';

describe('countAlbumPhotos', () => {
  it('cuenta solo las fotos reales, no los huecos', () => {
    const pages = [
      { images: ['a', null, 'b'] },
      { images: [null, null] },
      { images: ['c'] },
    ];
    expect(countAlbumPhotos(pages)).toBe(3);
  });

  it('tolera entradas ausentes o malformadas', () => {
    expect(countAlbumPhotos(undefined)).toBe(0);
    expect(countAlbumPhotos(null)).toBe(0);
    expect(countAlbumPhotos([])).toBe(0);
    expect(countAlbumPhotos([{}, { images: null }] as any)).toBe(0);
  });

  it('detecta la pérdida que motivó la guarda anti-pérdida', () => {
    const before = [{ images: ['a', 'b', 'c'] }];
    const after = [{ images: [null, null, null] }];
    expect(countAlbumPhotos(before)).toBe(3);
    expect(countAlbumPhotos(after)).toBe(0);
  });
});

describe('countPersistedPhotos', () => {
  it('usa pages para álbumes', () => {
    expect(countPersistedPhotos({ pages: [{ images: ['a', 'b'] }], photos: [] })).toBe(2);
  });

  it('usa el array plano para calendarios', () => {
    expect(countPersistedPhotos({ photos: ['a', 'b', null] })).toBe(2);
  });

  it('devuelve 0 para un documento sin fotos (p. ej. álbum personalizado)', () => {
    expect(countPersistedPhotos({ productType: 'custom-album' })).toBe(0);
  });
});

describe('assertNoLocalUrls', () => {
  it('acepta un payload solo con URLs remotas', () => {
    const payload = {
      pages: [{ images: ['https://firebasestorage.googleapis.com/x?token=1'] }],
      coverData: { image: 'https://firebasestorage.googleapis.com/cover' },
    };
    expect(() => assertNoLocalUrls(payload)).not.toThrow();
  });

  it('rechaza blob: en cualquier profundidad', () => {
    expect(() => assertNoLocalUrls({ pages: [{ images: ['blob:http://x/abc'] }] }))
      .toThrow(/URL\(s\) locales/);
  });

  it('rechaza data:image', () => {
    expect(() => assertNoLocalUrls({ coverData: { image: 'data:image/png;base64,AAA' } }))
      .toThrow(/URL\(s\) locales/);
  });

  it('informa de cuántas encontró', () => {
    expect(() => assertNoLocalUrls({ photos: ['blob:a', 'blob:b', 'https://ok'] }))
      .toThrow(/2 URL\(s\) locales/);
  });

  it('no confunde una URL de Storage con una local', () => {
    expect(() => assertNoLocalUrls({ photos: ['https://x/blob:not-really'] })).not.toThrow();
  });
});

describe('sanitizeForFirestore', () => {
  it('convierte undefined de nivel superior en null', () => {
    expect(sanitizeForFirestore(undefined)).toBeNull();
  });

  it('omite las claves con undefined', () => {
    expect(sanitizeForFirestore({ a: 1, b: undefined })).toEqual({ a: 1 });
  });

  it('recorre arrays y objetos anidados', () => {
    expect(sanitizeForFirestore({ p: [{ x: undefined, y: 2 }] })).toEqual({ p: [{ y: 2 }] });
  });

  it('deja pasar null y preserva Date', () => {
    const d = new Date(0);
    expect(sanitizeForFirestore({ a: null, d })).toEqual({ a: null, d });
  });
});

describe('SCHEMA_VERSION', () => {
  it('marca los documentos escritos con photoCount', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
  });
});

describe('isLegacyOrder', () => {
  it('un pedido sin createdSchemaVersion es del sistema anterior', () => {
    expect(isLegacyOrder({ status: 'saved_draft', schemaVersion: 2 })).toBe(true);
    expect(isLegacyOrder({})).toBe(true);
    expect(isLegacyOrder(null)).toBe(true);
  });

  it('re-guardar un pedido viejo con código nuevo no borra la marca (schemaVersion sube, createdSchemaVersion no)', () => {
    expect(isLegacyOrder({ schemaVersion: SCHEMA_VERSION })).toBe(true);
  });

  it('un pedido creado con v3 o posterior no es del sistema anterior', () => {
    expect(isLegacyOrder({ createdSchemaVersion: 3 })).toBe(false);
    expect(isLegacyOrder({ createdSchemaVersion: SCHEMA_VERSION })).toBe(false);
  });

  it('un álbum personalizado recién creado no sale como sistema anterior', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.doc).mockReturnValue({ id: 'custom-1' } as any);
    vi.mocked(firestore.setDoc).mockClear();
    await createCustomAlbumOrder('uid-1', 'customAlbum20x20');
    const payload = vi.mocked(firestore.setDoc).mock.calls[0][1];
    expect(isLegacyOrder(payload)).toBe(false);
  });
});

describe('resolveProductString', () => {
  it('el calendario va por la rama de calendario aunque product.type sea su formato', () => {
    const calendar = { id: 'base-calendar', name: 'Classic Calendar', type: 'wall-notes' };
    expect(resolveProductString(calendar, 'calendar')).toContain('calendar');
  });

  it('sin productType cae a product.type / id / name', () => {
    expect(resolveProductString({ type: 'Album' })).toBe('album');
    expect(resolveProductString({ id: 'x-photobook' })).toBe('x-photobook');
    expect(resolveProductString(null)).toBe('');
  });
});

/**
 * Tarea de subida falsa: emite 50 % y 100 % y termina en el siguiente tick.
 * `hang: true` la deja a medias hasta que se cancele.
 */
let uploadMode: { hang?: boolean } = {};
const fakeUpload = (r: any, blob: Blob) => {
  let handlers: { next?: any; error?: any; done?: any } = {};
  const total = Math.max(1, blob.size);
  const task: any = {
    snapshot: { ref: r, bytesTransferred: 0, totalBytes: total },
    cancel: vi.fn(() => { setTimeout(() => handlers.error?.(new Error('storage/canceled'))); return true; }),
    on: (_e: string, next: any, error: any, done: any) => {
      handlers = { next, error, done };
      setTimeout(() => {
        next({ bytesTransferred: total / 2, totalBytes: total });
        if (uploadMode.hang) return;
        next({ bytesTransferred: total, totalBytes: total });
        done();
      });
    },
  };
  lastTask = task;
  return task;
};
let lastTask: any;

describe('buildLoosePhotos (calendario)', () => {
  const makeCtx = (): UploadContext => ({
    folderPath: 'orders/u1/o1',
    knownUrls: {},
    newUrls: {},
    failures: [],
    tick: vi.fn(),
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    const storage = await import('firebase/storage');
    vi.mocked(storage.ref).mockImplementation((_s: any, path?: string) => ({ fullPath: path }) as any);
    vi.mocked(storage.uploadBytesResumable).mockImplementation(fakeUpload as any);
    vi.mocked(storage.getDownloadURL).mockImplementation(async (r: any) => `https://storage/${r.fullPath}?token=t`);
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['x']) })));
    uploadMode = {};
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('nunca reutiliza la ruta de Storage de un slot (sobrescribir invalidaba la URL anterior → "No se cargó")', async () => {
    const storage = await import('firebase/storage');
    const first = await buildLoosePhotos(['blob:http://x/a'], makeCtx());
    const second = await buildLoosePhotos(['blob:http://x/b'], makeCtx());
    const paths = vi.mocked(storage.ref).mock.calls.map(c => c[1]);
    expect(paths).toHaveLength(2);
    expect(paths[0]).not.toBe(paths[1]);
    expect(paths.every(p => String(p).startsWith('orders/u1/o1/loose_photos/photo0'))).toBe(true);
    expect(first[0]).not.toBe(second[0]);
  });

  it('conserva los huecos intermedios para que el índice siga siendo el mes', async () => {
    const result = await buildLoosePhotos(
      ['https://storage/x/photo0?token=1', '', 'blob:http://x/c', '', ''],
      makeCtx()
    );
    expect(result).toHaveLength(3);
    expect(result[0]).toBe('https://storage/x/photo0?token=1');
    expect(result[1]).toBe('');
    expect(result[2]).toMatch(/^https:\/\/storage\/orders\/u1\/o1\/loose_photos\/photo2_/);
  });

  it('no resube una URL remota ni una blob: ya conocida', async () => {
    const storage = await import('firebase/storage');
    const ctx = makeCtx();
    ctx.knownUrls['blob:http://x/known'] = 'https://storage/x/known?token=k';
    const result = await buildLoosePhotos(['https://storage/x/r?token=r', 'blob:http://x/known'], ctx);
    expect(result).toEqual(['https://storage/x/r?token=r', 'https://storage/x/known?token=k']);
    expect(storage.uploadBytesResumable).not.toHaveBeenCalled();
  });

  it('no sube una foto vacía/ilegible: la marca como "unreadable" sin reintentar', async () => {
    const storage = await import('firebase/storage');
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob([]) })));
    const ctx = makeCtx();
    const result = await buildLoosePhotos(['blob:http://x/broken'], ctx);
    expect(result).toEqual([]);
    expect(storage.uploadBytesResumable).not.toHaveBeenCalled();
    expect(ctx.failures).toEqual([{ pageIndex: 0, slotIndex: 0, sourceUrl: 'blob:http://x/broken', reason: 'unreadable' }]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('informa el avance de la foto en curso, no solo al terminarla (la barra ya no se queda en 0 %)', async () => {
    const ctx = makeCtx();
    const partial = vi.fn();
    ctx.partial = partial;
    await buildLoosePhotos(['blob:http://x/a'], ctx);
    expect(partial).toHaveBeenCalledWith(0.5);
    expect(partial).toHaveBeenCalledWith(1);
    expect(ctx.tick).toHaveBeenCalledTimes(1);
  });

  it('un guardado abandonado cancela la subida en curso y no la cuenta como foto fallida', async () => {
    uploadMode = { hang: true };
    const ctx = makeCtx();
    const controller = new AbortController();
    ctx.signal = controller.signal;
    const pending = buildLoosePhotos(['blob:http://x/a', 'blob:http://x/b'], ctx);
    await vi.waitFor(() => expect(lastTask).toBeTruthy());
    await new Promise(r => setTimeout(r, 5));
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(SaveCancelledError);
    expect(lastTask.cancel).toHaveBeenCalled();
    expect(ctx.failures).toEqual([]);
    const storage = await import('firebase/storage');
    // Ni reintenta ni pasa a la siguiente foto.
    expect(storage.uploadBytesResumable).toHaveBeenCalledTimes(1);
  });
});

describe('updateOrderDesign sobre un pedido pagado', () => {
  const url = (i: number) => `https://firebasestorage.googleapis.com/o/p${i}.jpg?alt=media`;
  const paidOrder = (status: string, pages: number) => ({
    exists: () => true,
    data: () => ({
      status, productType: 'album',
      pages: Array.from({ length: pages }, (_, i) => ({ pageIndex: i, images: [url(i)] })),
    }),
  });
  const design = (pages: number) => ({
    customization: {}, photos: Array.from({ length: pages }, (_, i) => [url(i)]),
  });

  beforeEach(async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.doc).mockReturnValue({ id: 'paid-1' } as any);
    vi.mocked(firestore.updateDoc).mockClear();
  });

  it('rechaza un guardado que cambia el número de páginas y no escribe nada', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockResolvedValue(paidOrder('paid', 4) as any);
    await expect(updateOrderDesign('paid-1', 'uid-1', design(6))).rejects.toBeInstanceOf(PageCountChangedError);
    await expect(updateOrderDesign('paid-1', 'uid-1', design(3))).rejects.toBeInstanceOf(PageCountChangedError);
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('con las mismas páginas guarda sin tocar el estado del pedido', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockResolvedValue(paidOrder('mock_paid', 4) as any);
    await updateOrderDesign('paid-1', 'uid-1', design(4));
    const payload = vi.mocked(firestore.updateDoc).mock.calls[0][1] as any;
    expect(payload.pages).toHaveLength(4);
    expect(payload.status).toBeUndefined();
  });

  it('un borrador sí puede cambiar de páginas', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockResolvedValue(paidOrder('saved_draft', 4) as any);
    await updateOrderDesign('paid-1', 'uid-1', design(6));
    expect(firestore.updateDoc).toHaveBeenCalledTimes(1);
  });
});

describe('devolver un pedido de producción a pagado', () => {
  const order = (data: any) => ({ exists: () => true, data: () => data });

  beforeEach(async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.doc).mockReturnValue({ id: 'o1' } as any);
    vi.mocked(firestore.updateDoc).mockClear();
  });

  it('al entrar a producción recuerda con qué estado de pago venía', async () => {
    const firestore = await import('firebase/firestore');
    await updateOrderStatus('o1', 'en_produccion', 'mock_paid');
    await updateOrderStatus('o1', 'enviado', 'en_produccion');
    const payloads = vi.mocked(firestore.updateDoc).mock.calls.map(c => c[1] as any);
    expect(payloads[0]).toMatchObject({ status: 'en_produccion', paidStatus: 'mock_paid' });
    expect(payloads[1]).not.toHaveProperty('paidStatus');
  });

  it('vuelve al estado recordado, o a `paid` en los pedidos que no lo tienen', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockResolvedValueOnce(order({ status: 'en_produccion', paidStatus: 'mock_paid' }) as any);
    expect(await returnOrderToPaid('o1')).toBe('mock_paid');
    vi.mocked(firestore.getDoc).mockResolvedValueOnce(order({ status: 'en_produccion' }) as any);
    expect(await returnOrderToPaid('o1')).toBe('paid');
    expect(vi.mocked(firestore.updateDoc).mock.calls.map(c => (c[1] as any).status)).toEqual(['mock_paid', 'paid']);
  });

  it('no hace retroceder un pedido que ya salió de producción', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockResolvedValueOnce(order({ status: 'enviado' }) as any);
    await expect(returnOrderToPaid('o1')).rejects.toBeInstanceOf(OrderNotInProductionError);
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });
});

describe('guardado por tandas: reutiliza lo ya subido', () => {
  const makeCtx = (hooks: UploadContext['hooks']): UploadContext => ({
    folderPath: 'orders/u1/o1', knownUrls: {}, newUrls: {}, failures: [], tick: vi.fn(), hooks,
  });

  beforeEach(async () => {
    vi.clearAllMocks();
    const storage = await import('firebase/storage');
    vi.mocked(storage.ref).mockImplementation((_s: any, path?: string) => ({ fullPath: path }) as any);
    vi.mocked(storage.uploadBytesResumable).mockImplementation(fakeUpload as any);
    vi.mocked(storage.getDownloadURL).mockImplementation(async (r: any) => `https://storage/${r.fullPath}?token=t`);
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['x']) })));
    uploadMode = {};
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it('una foto que el registro ya conoce no se vuelve a subir', async () => {
    const storage = await import('firebase/storage');
    const lookup = vi.fn(async (_folder: string, src: string) => (src === 'blob:http://x/a' ? 'https://storage/prev/a' : null));
    const onUploaded = vi.fn();
    const ctx = makeCtx({ lookup, onUploaded });
    const result = await buildLoosePhotos(['blob:http://x/a', 'blob:http://x/b'], ctx);
    expect(result[0]).toBe('https://storage/prev/a');
    expect(result[1]).toMatch(/^https:\/\/storage\/orders\/u1\/o1\/loose_photos\/photo1_/);
    expect(storage.uploadBytesResumable).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith('orders/u1/o1', 'blob:http://x/a');
    // Solo se anota lo subido ahora, en la carpeta del pedido.
    expect(onUploaded).toHaveBeenCalledTimes(1);
    expect(onUploaded).toHaveBeenCalledWith('orders/u1/o1', 'blob:http://x/b', result[1]);
    expect(ctx.tick).toHaveBeenCalledTimes(2);
  });

  it('si el registro falla, se sube igual (nunca rompe el guardado)', async () => {
    const storage = await import('firebase/storage');
    const ctx = makeCtx({
      lookup: async () => { throw new Error('idb'); },
      onUploaded: () => { throw new Error('idb'); },
    });
    const result = await buildLoosePhotos(['blob:http://x/a'], ctx);
    expect(result[0]).toMatch(/^https:\/\/storage\//);
    expect(storage.uploadBytesResumable).toHaveBeenCalledTimes(1);
    expect(ctx.failures).toEqual([]);
  });
});

describe('createDraftOrder con id reservado', () => {
  const design = { customization: {}, photos: [['https://storage/x/a?token=1']] };

  beforeEach(async () => {
    vi.clearAllMocks();
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.doc).mockImplementation(((_a: any, _b?: any, id?: string) => ({ id: id ?? 'fresh-id' })) as any);
  });

  it('usa el id reservado si el pedido aún no existe (las reglas responden permission-denied)', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockRejectedValue(Object.assign(new Error('denied'), { code: 'permission-denied' }));
    const res = await createDraftOrder('u1', design, { type: 'album' }, undefined, undefined, 'album', 'saved_draft', undefined, false, undefined, { reservedOrderId: 'reserved-1' });
    expect(res.orderId).toBe('reserved-1');
    expect(firestore.setDoc).toHaveBeenCalledTimes(1);
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('si el id reservado ya es un pedido, NO lo pisa: crea uno nuevo', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockResolvedValue({ exists: () => true, data: () => ({ status: 'saved_draft' }) } as any);
    const res = await createDraftOrder('u1', design, { type: 'album' }, undefined, undefined, 'album', 'saved_draft', undefined, false, undefined, { reservedOrderId: 'reserved-1' });
    expect(res.orderId).toBe('fresh-id');
    expect(firestore.updateDoc).not.toHaveBeenCalled();
    expect(firestore.setDoc).toHaveBeenCalledTimes(1);
  });

  it('si no se puede comprobar (sin red), falla sin escribir', async () => {
    const firestore = await import('firebase/firestore');
    vi.mocked(firestore.getDoc).mockRejectedValue(Object.assign(new Error('offline'), { code: 'unavailable' }));
    await expect(
      createDraftOrder('u1', design, { type: 'album' }, undefined, undefined, 'album', 'saved_draft', undefined, false, undefined, { reservedOrderId: 'reserved-1' })
    ).rejects.toThrow('offline');
    expect(firestore.setDoc).not.toHaveBeenCalled();
  });
});

describe('runWithConcurrency', () => {
  it('procesa todo sin pasar del límite de tareas a la vez', async () => {
    let active = 0, peak = 0;
    const done: number[] = [];
    await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async n => {
      active++; peak = Math.max(peak, active);
      await new Promise(r => setTimeout(r, (n % 3) * 3));
      done.push(n);
      active--;
    });
    expect(peak).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('tras un error no empieza más tareas, espera a las que corrían y relanza el error', async () => {
    const started: number[] = [];
    let finished = 0;
    const run = runWithConcurrency([1, 2, 3, 4, 5, 6], 2, async n => {
      started.push(n);
      if (n === 1) throw new SaveCancelledError();
      await new Promise(r => setTimeout(r, 10));
      finished++;
    });
    await expect(run).rejects.toBeInstanceOf(SaveCancelledError);
    expect(started).toEqual([1, 2]);
    expect(finished).toBe(1); // la que ya corría terminó antes de rechazar
  });
});

describe('buildAlbumPages (subida en paralelo)', () => {
  let active = 0;
  let peak = 0;

  beforeEach(async () => {
    vi.clearAllMocks();
    active = 0; peak = 0;
    const storage = await import('firebase/storage');
    vi.mocked(storage.ref).mockImplementation((_s: any, path?: string) => ({ fullPath: path }) as any);
    // Cada subida tarda distinto según la foto: terminan en desorden.
    vi.mocked(storage.uploadBytesResumable).mockImplementation(((r: any, blob: Blob) => {
      const total = Math.max(1, blob.size);
      const delay = (String(r.fullPath).length * 7) % 13;
      return {
        snapshot: { ref: r },
        cancel: vi.fn(),
        on: (_e: string, next: any, _error: any, done: any) => {
          active++; peak = Math.max(peak, active);
          setTimeout(() => {
            next({ bytesTransferred: total, totalBytes: total });
            active--;
            done();
          }, delay);
        },
      };
    }) as any);
    vi.mocked(storage.getDownloadURL).mockImplementation(async (r: any) => `https://storage/${r.fullPath}?token=t`);
    vi.stubGlobal('fetch', vi.fn(async (u: string) => ({ blob: async () => new Blob([u.includes('broken') ? '' : 'x']) })));
  });

  afterEach(() => vi.unstubAllGlobals());

  const makeCtx = (): UploadContext => ({
    folderPath: 'orders/u1/o1', knownUrls: {}, newUrls: {}, failures: [], tick: vi.fn(),
  });

  it('sube varias a la vez (máx. 3) y cada foto queda en su página y hueco', async () => {
    const photos = Array.from({ length: 8 }, (_, i) => [`blob:http://x/p${i}a`, `blob:http://x/p${i}b`]);
    const ctx = makeCtx();
    const pages = await buildAlbumPages({ photos }, ctx);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(3);
    expect(pages.map(p => p.pageIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    pages.forEach((p, i) => {
      expect(p.images[0]).toMatch(new RegExp(`/photos/${i}_0_`));
      expect(p.images[1]).toMatch(new RegExp(`/photos/${i}_1_`));
      expect(ctx.newUrls[`blob:http://x/p${i}a`]).toBe(p.images[0]);
    });
    expect(ctx.tick).toHaveBeenCalledTimes(16);
  });

  it('la misma foto en dos huecos se sube una sola vez', async () => {
    const storage = await import('firebase/storage');
    const ctx = makeCtx();
    const pages = await buildAlbumPages({ photos: [['blob:http://x/same'], ['blob:http://x/same']] }, ctx);
    expect(storage.uploadBytesResumable).toHaveBeenCalledTimes(1);
    expect(pages[0].images[0]).toBe(pages[1].images[0]);
    expect(ctx.tick).toHaveBeenCalledTimes(2);
  });

  it('los fallos se listan por página y hueco aunque terminen en desorden', async () => {
    const ctx = makeCtx();
    await buildAlbumPages({ photos: [['blob:http://x/ok', 'blob:http://x/broken2'], ['blob:http://x/broken1']] }, ctx);
    expect(ctx.failures.map(f => [f.pageIndex, f.slotIndex, f.reason])).toEqual([
      [0, 1, 'unreadable'],
      [1, 0, 'unreadable'],
    ]);
  });

  it('la barra suma el avance de las subidas simultáneas sin pasarse', async () => {
    const ctx = makeCtx();
    const seen: number[] = [];
    ctx.partial = f => seen.push(f);
    await buildAlbumPages({ photos: [['blob:http://x/a'], ['blob:http://x/b'], ['blob:http://x/c']] }, ctx);
    expect(Math.max(...seen)).toBeLessThanOrEqual(3);
    expect(seen.length).toBeGreaterThan(0);
  });
});

describe('cajón del lienzo en blanco en el pedido', () => {
  const stored = (n: number) => `https://storage/orders%2Fu1%2Fo1%2Fphotos%2F${n}`;
  const design = (photos: string[][], photoDrawer: string[] | null) =>
    ({ photos, photoDrawer, customization: { size: 'Cuadrado 20x20 cm' }, coverData: {} });
  let existing: any;

  beforeEach(async () => {
    vi.clearAllMocks();
    const storage = await import('firebase/storage');
    vi.mocked(storage.ref).mockImplementation((_s: any, path?: string) => ({ fullPath: path }) as any);
    vi.mocked(storage.uploadBytesResumable).mockImplementation(((r: any) => ({
      snapshot: { ref: r }, cancel: vi.fn(),
      on: (_e: string, _n: any, _err: any, done: any) => { setTimeout(done, 1); },
    })) as any);
    vi.mocked(storage.getDownloadURL).mockImplementation(async (r: any) => `https://storage/${r.fullPath}?token=t`);
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['x']) })));
    const firestore = await import('firebase/firestore');
    existing = null;
    vi.mocked(firestore.doc).mockReturnValue({ id: 'o1' } as any);
    vi.mocked(firestore.getDoc).mockImplementation(async () => ({ exists: () => !!existing, data: () => existing }) as any);
  });
  afterEach(() => vi.unstubAllGlobals());

  const save = async (d: any) => {
    const firestore = await import('firebase/firestore');
    await createDraftOrder('u1', d, { type: 'album' }, undefined, 'o1', 'album', 'saved_draft');
    const call = existing ? vi.mocked(firestore.updateDoc).mock.calls.at(-1) : vi.mocked(firestore.setDoc).mock.calls.at(-1);
    return (call as any)[1];
  };

  it('sube las fotos del cajón, en orden, y se reabren igual; no cuentan como colocadas', async () => {
    const blank = Array.from({ length: 40 }, () => [] as string[]);
    blank[3] = ['', 'blob:http://x/puesta'];
    const payload = await save(design(blank, ['blob:http://x/a', stored(9), 'blob:http://x/c']));
    expect(payload.photoDrawer).toHaveLength(3);
    expect(payload.photoDrawer[0]).toMatch(/\/photos\/40_0_/);
    expect(payload.photoDrawer[1]).toBe(stored(9));
    expect(payload.photoDrawer[2]).toMatch(/\/photos\/40_2_/);
    expect(payload.photoCount).toBe(1);
    expect(payload.photos).toHaveLength(1);

    const { buildDesignDataFromOrder } = await import('../app/utils/orderDesign');
    const reopened = buildDesignDataFromOrder(payload, 'album');
    expect(reopened.photoDrawer).toEqual(payload.photoDrawer);
    expect(reopened.photos).toHaveLength(40);
    expect(reopened.photos[3][1]).toMatch(/^https:/);
  });

  it('un álbum automático no lleva cajón', async () => {
    const payload = await save(design([[stored(1)]], null));
    expect('photoDrawer' in payload).toBe(false);
    const { buildDesignDataFromOrder } = await import('../app/utils/orderDesign');
    expect(buildDesignDataFromOrder(payload, 'album').photoDrawer).toBeNull();
  });

  it('devolver todas las fotos al cajón se puede guardar; perderlas de verdad, no', async () => {
    const urls = Array.from({ length: 12 }, (_, i) => stored(i));
    existing = { status: 'saved_draft', pages: [{ images: urls }], photoDrawer: [] };
    expect((await save(design([[], []], urls))).photoDrawer).toEqual(urls);
    existing = { status: 'saved_draft', pages: [{ images: [] }], photoDrawer: urls };
    await expect(save(design([[], []], []))).rejects.toBeInstanceOf(PhotoLossError);
  });
});

describe('buildAlbumPages: indicador «página X de Y»', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const storage = await import('firebase/storage');
    vi.mocked(storage.ref).mockImplementation((_s: any, path?: string) => ({ fullPath: path }) as any);
    vi.mocked(storage.uploadBytesResumable).mockImplementation(((r: any) => ({
      snapshot: { ref: r },
      cancel: vi.fn(),
      on: (_e: string, next: any, _error: any, done: any) => {
        // La primera página tarda más que las siguientes: terminan en desorden.
        const delay = String(r.fullPath).includes('/photos/0_') ? 25 : 2;
        setTimeout(() => { next({ bytesTransferred: 1, totalBytes: 1 }); done(); }, delay);
      },
    })) as any);
    vi.mocked(storage.getDownloadURL).mockImplementation(async (r: any) => `https://storage/${r.fullPath}?token=t`);
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['x']) })));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('solo avanza, y no cuenta una página hasta que ella y las anteriores están listas', async () => {
    const seen: [number, number][] = [];
    const ctx: UploadContext = {
      folderPath: 'orders/u1/o1', knownUrls: {}, newUrls: {}, failures: [], tick: vi.fn(),
      pages: (done, total) => seen.push([done, total]),
    };
    // Página 0 lenta; páginas 1 y 2 rápidas; la 3 ya estaba subida (URL remota).
    await buildAlbumPages({
      photos: [['blob:http://x/a'], ['blob:http://x/b'], ['blob:http://x/c'], ['https://storage/ya?token=1']],
    }, ctx);
    expect(seen[0]).toEqual([0, 4]);
    expect(seen.at(-1)).toEqual([4, 4]);
    const counts = seen.map(([d]) => d);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    // Mientras la página 0 no termina, el indicador se queda en 0 aunque 1–3 estén listas.
    expect(counts.filter(d => d > 0 && d < 4)).toEqual([]);
  });
});
