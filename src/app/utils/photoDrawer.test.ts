import { beforeEach, describe, expect, it } from 'vitest';
import { createBlankAlbum, drawerSignature, photosDropped, placeFromDrawer, returnToDrawer } from './photoDrawer';
import { deletePages, fromAlbumStateToProps } from './albumStateUtils';
import { __resetUploadLedgerMemory, registerPhotoSignature } from './uploadLedger';

beforeEach(() => __resetUploadLedgerMemory());

describe('cajón del lienzo en blanco', () => {
  it('el álbum nace con todas las páginas vacías', () => {
    const { photos, textBoxSlots } = fromAlbumStateToProps(createBlankAlbum(40));
    expect(photos).toHaveLength(40);
    expect(photos.flat()).toEqual([]);
    expect(textBoxSlots).toEqual({});
  });

  it('colocar una foto la saca del cajón y la deja en ese marco exacto, con su firma', () => {
    registerPhotoSignature('blob:b', 'b.jpg|1|1');
    const before = createBlankAlbum(2);
    const r = placeFromDrawer(before, ['blob:a', 'blob:b', 'blob:c'], 1, 1, 2)!;
    expect(r.drawer).toEqual(['blob:a', 'blob:c']);
    expect(r.state[1].photos).toEqual(['', '', 'blob:b']);
    expect(r.state[1].signatures).toEqual(['', '', 'b.jpg|1|1']);
    expect(before[1].photos).toEqual([]); // no muta
  });

  it('colocar sobre una foto las cambia: la anterior vuelve al cajón y su encuadre no se hereda', () => {
    const state = createBlankAlbum(1);
    state[0] = { photos: ['blob:x', 'blob:y'], crops: { 0: { zoom: 3 }, 1: { zoom: 2 } }, texts: {}, signatures: ['', ''] };
    const r = placeFromDrawer(state, ['blob:a', 'blob:b'], 0, 0, 0)!;
    expect(r.drawer).toEqual(['blob:x', 'blob:b']);
    expect(r.state[0].photos).toEqual(['blob:a', 'blob:y']);
    expect(r.state[0].crops).toEqual({ 1: { zoom: 2 } });
  });

  it('no tapa un texto ni acepta posiciones que no existen', () => {
    const state = createBlankAlbum(1);
    state[0].texts = { 0: { text: 'Hola' } };
    expect(placeFromDrawer(state, ['blob:a'], 0, 0, 0)).toBeNull();
    expect(placeFromDrawer(state, ['blob:a'], 5, 0, 1)).toBeNull();
    expect(placeFromDrawer(state, ['blob:a'], 0, 7, 0)).toBeNull();
  });

  it('quitar una foto la devuelve al cajón sin mover las demás ni los textos', () => {
    const state = createBlankAlbum(1);
    state[0] = { photos: ['blob:x', 'blob:y'], crops: { 0: { zoom: 3 } }, texts: { 2: { text: 'T' } }, signatures: ['s1', 's2'], variant: 3 };
    const r = returnToDrawer(state, ['blob:a'], 0, 0)!;
    expect(r.drawer).toEqual(['blob:x', 'blob:a']);
    expect(r.state[0]).toMatchObject({ photos: ['', 'blob:y'], crops: {}, texts: { 2: { text: 'T' } }, signatures: ['', 's2'], variant: 3 });
    expect(returnToDrawer(r.state, r.drawer, 0, 0)).toBeNull();
  });

  it('al borrar una página se sabe qué fotos se quedaron sin sitio, contando repetidas', () => {
    const state = createBlankAlbum(3);
    state[0].photos = ['u1', 'u2'];
    state[1].photos = ['u1', '', 'u3'];
    const { state: after } = deletePages(state, [1], { allowPhotoDeletion: true });
    expect(photosDropped(state, after)).toHaveLength(2);
    expect(photosDropped(state, after).sort()).toEqual(['u1', 'u3']);
    expect(photosDropped(state, state)).toEqual([]);
  });

  it('una foto ya subida usa su URL como firma; una local desconocida, ninguna', () => {
    expect(drawerSignature('https://x/a.jpg')).toBe('https://x/a.jpg');
    expect(drawerSignature('blob:zzz')).toBe('');
  });
});
