import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterReviewOrders, toIsoDate } from './orderReview';
import { deriveReviewKey } from './reviewKey';
import { stageChange } from './orderStage';
import { buildDesignDataFromOrder, detectProductType, restoreAlbumCover } from './orderDesign';

describe('búsqueda de pedidos en revisión', () => {
  const orders: Record<string, any>[] = [
    { id: 'abc12345', status: 'entregado', shippingAddress: { name: 'María Núñez', phone: '300123' }, coverData: { title: 'Boda' } },
    { id: 'def67890', status: 'en_produccion', customerEmail: 'ana@x.co' },
    { id: 'zzz', status: 'custom_pendiente', productType: 'custom-album' },
  ];
  const ids = (search: string, status = 'all') => filterReviewOrders(orders, search, status).map(o => o.id);

  it('incluye cualquier estado, salvo álbumes sin diseño', () => expect(ids('')).toEqual(['abc12345', 'def67890']));
  it('busca sin tildes ni mayúsculas y por varias palabras', () => expect(ids('nunez BODA')).toEqual(['abc12345']));
  it('busca por código y por correo', () => {
    expect(ids('#ABC123')).toEqual(['abc12345']);
    expect(ids('ana@x')).toEqual(['def67890']);
  });
  it('filtra por estado', () => expect(ids('', 'en_produccion')).toEqual(['def67890']));
  it('entiende fechas Timestamp e ISO', () => {
    expect(toIsoDate({ seconds: 0 })).toBe('1970-01-01T00:00:00.000Z');
    expect(toIsoDate('2026-01-02')).toBe('2026-01-02');
  });
});

describe('clave de revisión', () => {
  it('depende de la contraseña y de la sal, y es estable', async () => {
    const a = await deriveReviewKey('contraseña larga', 'sal', 1000);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await deriveReviewKey('contraseña larga'.normalize('NFD'), 'sal', 1000)).toBe(a);
    expect(await deriveReviewKey('contraseña largA', 'sal', 1000)).not.toBe(a);
    expect(await deriveReviewKey('contraseña larga', 'otra', 1000)).not.toBe(a);
  });
});

describe('diseño del pedido', () => {
  it('lee páginas y encuadres del álbum, con respaldo en el campo raíz', () => {
    const order = { pages: [{ images: ['u1', 'u2'], crops: { 0: { x: 1 } } }], photoCrops: { '0-0': { x: 9 }, '0-1': { x: 2 } } };
    const design = buildDesignDataFromOrder(order, 'album');
    expect(design.photos).toEqual([['u1', 'u2']]);
    expect(design.photoCrops).toEqual({ '0-0': { x: 1 }, '0-1': { x: 2 } });
  });
  it('distingue calendarios', () => {
    expect(detectProductType({ product: { name: 'Calendario' } })).toBe('calendar');
    expect(detectProductType({ productType: 'album' })).toBe('album');
  });
  it('recupera la foto de portada marcada como subida', () => {
    const restored = restoreAlbumCover({ coverContent: { coverImage: 'uploaded' } }, { image: 'https://x/f.jpg' });
    expect(restored.coverContent.coverImage).toBe('https://x/f.jpg');
  });
});

describe('cambio de etapa', () => {
  const now = '2026-12-21T00:00:00.000Z';

  it('un entregado vuelve a producción y conserva su fecha de entrega en el historial', () => {
    const change = stageChange({ status: 'entregado', deliveredAt: 'antes', paidStatus: 'paid' }, 'en_produccion', now)!;
    expect(change.fields).toEqual({ status: 'en_produccion', updatedAt: now });
    expect(change.entry).toEqual({ from: 'entregado', to: 'en_produccion', at: now, deliveredAt: 'antes' });
  });
  it('un entregado antiguo, sin fecha de entrega, guarda su última actualización', () =>
    expect(stageChange({ status: 'entregado', updatedAt: 'vieja' }, 'en_produccion', now)!.entry.deliveredAt).toBe('vieja'));
  it('volver a entregar pone la fecha nueva', () =>
    expect(stageChange({ status: 'enviado' }, 'entregado', now)!.fields.deliveredAt).toBe(now));
  it('volver a pagado respeta si se cerró sin cobro, y salir de pagado lo recuerda', () => {
    expect(stageChange({ status: 'enviado', paidStatus: 'mock_paid' }, 'pagado', now)!.fields.status).toBe('mock_paid');
    expect(stageChange({ status: 'enviado' }, 'pagado', now)!.fields.status).toBe('paid');
    expect(stageChange({ status: 'mock_paid' }, 'enviado', now)!.fields.paidStatus).toBe('mock_paid');
  });
  it('no mueve pedidos sin pagar ni a la misma etapa', () => {
    for (const status of ['draft', 'saved_draft', 'pending_payment', 'custom_pendiente', undefined]) {
      expect(stageChange({ status }, 'en_produccion', now)).toBeNull();
    }
    expect(stageChange({ status: 'mock_paid' }, 'pagado', now)).toBeNull();
  });
});

it('el modo de revisión no puede guardar el diseño de un pedido', () => {
  const dir = join(__dirname, '../components/review');
  for (const file of readdirSync(dir)) {
    expect(readFileSync(join(dir, file), 'utf8'), file)
      .not.toMatch(/\b(setDoc|updateDoc|deleteDoc|addDoc|writeBatch|uploadBytes\w*|createDraftOrder|updateOrder\w*|saveCompleteOrder|saveEditSession)\b|\/Creator'/);
  }
});
