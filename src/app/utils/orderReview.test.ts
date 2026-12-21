import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterReviewOrders, toIsoDate } from './orderReview';
import { deriveReviewKey } from './reviewKey';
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

it('el modo de revisión no tiene ninguna ruta de escritura de pedidos', () => {
  const dir = join(__dirname, '../components/review');
  for (const file of readdirSync(dir)) {
    expect(readFileSync(join(dir, file), 'utf8'), file)
      .not.toMatch(/\b(setDoc|updateDoc|deleteDoc|addDoc|writeBatch|uploadBytes\w*|createDraftOrder|updateOrder\w*|saveCompleteOrder|saveEditSession)\b|\/Creator'/);
  }
});
