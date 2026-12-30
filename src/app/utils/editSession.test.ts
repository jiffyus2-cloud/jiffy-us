import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const drafts = new Map<string, any>();
let pending: any[] = [];
let failing = false;
vi.mock('./draftDb', () => ({
  putDraft: async (k: string, v: unknown) => { if (failing) throw new Error('cuota'); drafts.set(k, v); },
  getDraft: async (k: string) => { if (failing) throw new Error('cuota'); return drafts.get(k); },
  deleteDraft: async (k: string) => { if (failing) throw new Error('cuota'); drafts.delete(k); },
}));
vi.mock('./photoStore', () => ({
  PENDING_PHOTO_TTL_MS: 24 * 60 * 60 * 1000,
  loadPendingPhotos: async (scope: string) => pending.filter(r => (r.scope ?? 'album') === scope),
}));

import {
  clearEditSession, decideResume, canResumeAssist, assistSessionUid, autosaveDelay, loadEditSession, markEditing, relinkDesign, reviveEditSession,
  saveEditSession, unmarkEditing, wasReloadedWhileEditing, type EditSession, type SessionDesign,
} from './editSession';
import { __resetUploadLedgerMemory, registerPhotoSignature, signatureForUrl } from './uploadLedger';

const design = (photos: any, extra: Partial<SessionDesign> = {}): SessionDesign => ({
  photos, photoCrops: { '0-1': { x: 10, y: 20, zoom: 2 } }, textBoxSlots: { 1: { 0: { text: 'Hola' } } },
  pageLayouts: {}, pageLayoutVariants: { 0: 2 }, customization: { size: 'Cuadrado 20x20 cm' }, ...extra,
});
const session = (over: Partial<EditSession> = {}): EditSession => ({
  id: 's1', uid: 'u1', savedAt: Date.now(), productType: 'album', product: { id: 'album' }, step: 'organize',
  orderId: 'o1', paidOrderId: null, design: design([['blob:a', 'blob:b'], ['https://x/c.jpg']]),
  signatures: {}, uploadedUrlMap: {}, dirty: true, serverSavedAt: null, reservedOrderId: null, ...over,
});

beforeEach(() => {
  drafts.clear(); pending = []; failing = false; __resetUploadLedgerMemory();
  let n = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:nueva-${++n}`);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('recuperar una edición tras la recarga', () => {
  it('rehace las fotos por su firma y conserva huecos, recortes y textos', async () => {
    registerPhotoSignature('blob:a', 'a.jpg|1|1');
    registerPhotoSignature('blob:b', 'b.jpg|2|2');
    const { savedAt: _s, signatures: _g, ...input } = session({
      design: design([['blob:a', '', 'blob:b'], ['https://x/c.jpg', 'blob:a']]),
      uploadedUrlMap: { 'blob:a': 'https://x/a.jpg' },
    });
    await saveEditSession(input);

    __resetUploadLedgerMemory(); // la página se recargó: toda la memoria se fue
    pending = [{ signature: 'a.jpg|1|1', blob: new Blob(['a']) }, { signature: 'b.jpg|2|2', blob: new Blob(['b']) }];
    const loaded = (await loadEditSession('u1'))!;
    const revived = await reviveEditSession(loaded);

    expect(revived.design.photos).toEqual([['blob:nueva-1', '', 'blob:nueva-2'], ['https://x/c.jpg', 'blob:nueva-1']]);
    expect(revived.design.photoCrops).toEqual(input.design.photoCrops);
    expect(revived.design.textBoxSlots).toEqual(input.design.textBoxSlots);
    // Lo ya subido no se vuelve a subir, y la firma sirve para reanudar el resto.
    expect(revived.uploadedUrlMap['blob:nueva-1']).toBe('https://x/a.jpg');
    expect(signatureForUrl('blob:nueva-2')).toBe('b.jpg|2|2');
  });

  it('las fotos del cajón (lienzo en blanco) también se recuperan', async () => {
    registerPhotoSignature('blob:c1', 'c1.jpg|1|1');
    const { savedAt: _s, signatures: _g, ...input } = session({
      design: design([[], []], { photoDrawer: ['blob:c1', 'https://x/c2.jpg', 'blob:c3'] }),
      uploadedUrlMap: { 'blob:c3': 'https://x/c3.jpg' },
    });
    await saveEditSession(input);
    __resetUploadLedgerMemory();
    pending = [{ signature: 'c1.jpg|1|1', blob: new Blob(['c']) }];
    const revived = await reviveEditSession((await loadEditSession('u1'))!);
    expect(revived.design.photoDrawer).toEqual(['blob:nueva-1', 'https://x/c2.jpg', 'https://x/c3.jpg']);
    expect(revived.design.photos).toEqual([[], []]);
  });

  it('sin copia local usa la foto ya subida; si no hay ninguna, deja la URL para que el editor avise', async () => {
    const revived = await reviveEditSession(session({
      signatures: { 'blob:a': 'a', 'blob:b': 'b' }, uploadedUrlMap: { 'blob:a': 'https://x/a.jpg' },
    }));
    expect(revived.design.photos).toEqual([['https://x/a.jpg', 'blob:b'], ['https://x/c.jpg']]);
  });

  it('si la página no se recargó, las fotos vivas no se tocan', async () => {
    registerPhotoSignature('blob:a', 'a');
    registerPhotoSignature('blob:b', 'b');
    const s = session();
    expect((await reviveEditSession(s)).design.photos).toEqual(s.design.photos);
  });

  it('un calendario no toma fotos del álbum', async () => {
    pending = [{ signature: 'a', blob: new Blob(['a']) }];
    const revived = await reviveEditSession(session({
      productType: 'calendar', design: design(['blob:a', '']), signatures: { 'blob:a': 'a' },
    }));
    expect(revived.design.photos).toEqual(['blob:a', '']);
  });

  it('la portada se rehace desde su propia copia', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('blob muerta'); });
    drafts.set('editing_cover:u1', { url: 'blob:cover', blob: new Blob(['c']) });
    const revived = await reviveEditSession(session({
      design: design([], { customization: { size: 'x', coverContent: { coverTitle: 'T', coverImage: 'blob:cover' } } }),
    }));
    expect(revived.design.customization.coverContent).toEqual({ coverTitle: 'T', coverImage: 'blob:nueva-1' });
  });
});

describe('almacenamiento de la sesión', () => {
  const input = () => { const { savedAt: _s, signatures: _g, ...rest } = session(); return rest; };

  it('caduca y no se mezcla entre cuentas', async () => {
    await saveEditSession(input());
    expect(await loadEditSession('otra')).toBeNull();
    expect((await loadEditSession('u1'))?.id).toBe('s1');
    expect(await loadEditSession('u1', -1)).toBeNull();
  });

  it('borrar por id respeta la sesión más nueva de otra pestaña', async () => {
    await saveEditSession({ ...input(), id: 's2' });
    await clearEditSession('u1', 's1');
    expect((await loadEditSession('u1'))?.id).toBe('s2');
    await clearEditSession('u1', 's2');
    expect(await loadEditSession('u1')).toBeNull();
  });

  it('nunca lanza aunque el almacenamiento falle', async () => {
    failing = true;
    await expect(saveEditSession(input())).resolves.toBeUndefined();
    await expect(loadEditSession('u1')).resolves.toBeNull();
    await expect(clearEditSession('u1')).resolves.toBeUndefined();
  });
});

describe('decideResume', () => {
  const draft = ['draft', 'saved_draft', 'pending_payment'];
  const at = (ms: number) => new Date(ms).toISOString();
  const now = Date.now();

  it('manda lo local: sin pedido, sin red o con cambios sin subir', () => {
    expect(decideResume(session(), null, draft)).toBe('local');
    expect(decideResume(session({ dirty: true }), { status: 'saved_draft', updatedAt: at(now + 3600_000) }, draft)).toBe('local');
    expect(decideResume(session({ dirty: false, serverSavedAt: now }), { status: 'saved_draft', updatedAt: at(now) }, draft)).toBe('local');
  });

  it('un pedido que ya avanzó no se pisa', () => {
    expect(decideResume(session(), { status: 'paid' }, draft)).toBe('drop');
    expect(decideResume(session({ paidOrderId: 'o1' }), { status: 'en_produccion' }, ['paid', 'mock_paid'])).toBe('drop');
  });

  it('usa el servidor si se guardó después en otro dispositivo y aquí no había nada pendiente', () => {
    const s = session({ dirty: false, serverSavedAt: now - 3600_000 });
    expect(decideResume(s, { status: 'saved_draft', updatedAt: at(now) }, draft)).toBe('server');
  });

  it('un borrador borrado solo se rescata si había trabajo sin guardar', () => {
    expect(decideResume(session({ dirty: true }), 'missing', draft)).toBe('local');
    expect(decideResume(session({ dirty: false }), 'missing', draft)).toBe('drop');
    expect(decideResume(session({ dirty: true, paidOrderId: 'p' }), 'missing', draft)).toBe('drop');
  });
});

describe('marca de recarga', () => {
  it('solo reconoce la misma entrada del historial y la misma sesión', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k),
    });
    markEditing('k1', 's1');
    expect(wasReloadedWhileEditing('k1', 's1')).toBe(true);
    expect(wasReloadedWhileEditing('k2', 's1')).toBe(false); // llegó por un enlace nuevo
    expect(wasReloadedWhileEditing('k1', 's2')).toBe(false); // otra pestaña abrió otra edición
    expect(wasReloadedWhileEditing('default', 's1')).toBe(true); // reabierta sin estado del historial
    expect(wasReloadedWhileEditing('default', 's2')).toBe(false);
    unmarkEditing();
    expect(wasReloadedWhileEditing('k1', 's1')).toBe(false);
  });
});

it('relinkDesign no modifica el diseño original', () => {
  const d = design([['blob:a']]);
  relinkDesign(d, new Map([['blob:a', 'blob:z']]));
  expect(d.photos).toEqual([['blob:a']]);
});

describe('autosaveDelay', () => {
  it('espera 20 s de calma, pero no más de un minuto desde el primer cambio', () => {
    expect(autosaveDelay(0, 0)).toBe(20_000);
    expect(autosaveDelay(0, 30_000)).toBe(20_000);
    expect(autosaveDelay(0, 50_000)).toBe(10_000);
    expect(autosaveDelay(0, 90_000)).toBe(0);
  });
});

describe('asistencia del equipo', () => {
  const saved = Date.parse('2026-12-10T12:00:00Z');
  const pending = () => session({ dirty: true, orderId: null, paidOrderId: 'p1', serverSavedAt: saved });

  it('retoma los cambios pendientes de ese pedido', () => {
    expect(canResumeAssist(pending(), { id: 'p1', updatedAt: '2026-12-10T12:00:00Z' })).toBe(true);
  });
  it('no los retoma en otro pedido, sin cambios, sin sesión o si el cliente guardó después', () => {
    expect(canResumeAssist(pending(), { id: 'p2' })).toBe(false);
    expect(canResumeAssist({ ...pending(), dirty: false }, { id: 'p1' })).toBe(false);
    expect(canResumeAssist(null, { id: 'p1' })).toBe(false);
    expect(canResumeAssist(pending(), { id: 'p1', updatedAt: '2026-12-10T13:00:00Z' })).toBe(false);
  });
  it('no comparte sitio con el diseño propio de la misma cuenta', () => {
    expect(assistSessionUid('u1')).not.toBe('u1');
  });
});
