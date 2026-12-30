/**
 * Cajón de fotos del modo «lienzo en blanco».
 *
 * En ese modo las fotos no se reparten solas: el álbum nace con todas sus
 * páginas vacías y las fotos esperan en el cajón (`photoDrawer`, una lista de
 * URLs) hasta que el cliente las arrastra a una página. Una foto está o en el
 * cajón o en una página, nunca en los dos sitios: colocarla la saca del cajón y
 * quitarla de la página la devuelve.
 *
 * `photoDrawer` vale `null` en los álbumes de reparto automático y una lista
 * (aunque esté vacía) en los manuales: eso es lo que distingue un modo del otro.
 *
 * Todo aquí es puro y trabaja sobre AlbumState, como albumStateUtils.
 */
import type { AlbumState, PageState } from './albumStateUtils';
import { signatureForUrl } from './uploadLedger';

export interface DrawerResult {
  state: AlbumState;
  drawer: string[];
}

const hasPhoto = (url: string | null | undefined): url is string => !!url && url.trim() !== '';

/** Firma de una foto suelta: la del archivo si se conoce; si ya está en la nube, su URL. */
export const drawerSignature = (url: string): string =>
  signatureForUrl(url) ?? (/^(blob:|data:)/.test(url) ? '' : url);

/** Álbum de `pages` páginas en blanco. */
export const createBlankAlbum = (pages: number): AlbumState =>
  Array.from({ length: pages }, () => ({ photos: [], crops: {}, texts: {}, signatures: [] }));

const withPage = (state: AlbumState, pageIndex: number, edit: (page: PageState) => void): AlbumState =>
  state.map((page, i) => {
    if (i !== pageIndex) return page;
    const copy: PageState = {
      ...page,
      photos: [...page.photos],
      crops: { ...page.crops },
      texts: { ...page.texts },
      signatures: [...page.signatures],
    };
    edit(copy);
    return copy;
  });

/**
 * Coloca la foto `drawerIndex` del cajón en un marco. Si el marco ya tenía foto,
 * esa vuelve al cajón, al mismo sitio que dejó la nueva. Devuelve `null` (sin
 * tocar nada) si la foto o la página no existen, o si el marco lleva un texto.
 */
export function placeFromDrawer(
  state: AlbumState, drawer: string[], drawerIndex: number, pageIndex: number, slotIndex: number,
): DrawerResult | null {
  const url = drawer[drawerIndex];
  const page = state[pageIndex];
  if (!hasPhoto(url) || !page || slotIndex < 0) return null;
  const previous = page.photos[slotIndex];
  if (!hasPhoto(previous) && page.texts[slotIndex] !== undefined) return null;

  const next = withPage(state, pageIndex, p => {
    while (p.photos.length <= slotIndex) p.photos.push('');
    while (p.signatures.length < p.photos.length) p.signatures.push('');
    p.photos[slotIndex] = url;
    p.signatures[slotIndex] = drawerSignature(url);
    delete p.crops[slotIndex]; // el encuadre era de la foto anterior
  });
  const rest = [...drawer];
  if (hasPhoto(previous)) rest.splice(drawerIndex, 1, previous);
  else rest.splice(drawerIndex, 1);
  return { state: next, drawer: rest };
}

/** Saca una foto de su página y la deja la primera del cajón. El marco queda vacío. */
export function returnToDrawer(
  state: AlbumState, drawer: string[], pageIndex: number, slotIndex: number,
): DrawerResult | null {
  const url = state[pageIndex]?.photos[slotIndex];
  if (!hasPhoto(url)) return null;
  const next = withPage(state, pageIndex, p => {
    p.photos[slotIndex] = '';
    p.signatures[slotIndex] = '';
    delete p.crops[slotIndex];
    while (p.photos.length > 0 && !hasPhoto(p.photos[p.photos.length - 1])) {
      p.photos.pop();
      p.signatures.length = Math.min(p.signatures.length, p.photos.length);
    }
  });
  return { state: next, drawer: [url, ...drawer] };
}

/**
 * Fotos que estaban en `before` y ya no están en `after` (se borró una página,
 * se achicó un diseño). Cuenta repeticiones: la misma foto puede estar dos veces.
 */
export function photosDropped(before: AlbumState, after: AlbumState): string[] {
  const left = new Map<string, number>();
  for (const url of after.flatMap(p => p.photos)) {
    if (hasPhoto(url)) left.set(url, (left.get(url) ?? 0) + 1);
  }
  return before.flatMap(p => p.photos).filter(url => {
    if (!hasPhoto(url)) return false;
    const n = left.get(url) ?? 0;
    if (n === 0) return true;
    left.set(url, n - 1);
    return false;
  });
}
