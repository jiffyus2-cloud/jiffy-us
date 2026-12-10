import { useEffect, useState, type RefObject } from 'react';
import { getPhotoPreview, releasePhotoPreview } from '../utils/photoPreview';
import { watchNearViewport } from '../utils/nearViewport';

/**
 * Copia liviana de `src` para pintarla en el editor, o `null` mientras no está
 * lista o el elemento queda lejos de la pantalla. Al alejarse se desmonta la
 * imagen y el navegador puede soltar su memoria; la copia sigue en caché, así
 * que al volver aparece enseguida.
 */
export function usePhotoPreview(ref: RefObject<Element | null>, src: string): string | null {
  const [near, setNear] = useState(false);
  const [preview, setPreview] = useState<{ for: string; url: string } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return watchNearViewport(el, setNear);
  }, [ref]);

  useEffect(() => {
    if (!near || !src) return;
    let cancelled = false;
    void getPhotoPreview(src).then(url => { if (!cancelled) setPreview({ for: src, url }); });
    return () => { cancelled = true; releasePhotoPreview(src); };
  }, [near, src]);

  return near && preview && preview.for === src ? preview.url : null;
}
