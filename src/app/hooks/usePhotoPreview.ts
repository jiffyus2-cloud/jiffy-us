import { useEffect, useState, type RefObject } from 'react';
import { getPhotoPreview, releasePhotoPreview } from '../utils/photoPreview';
import { watchNearViewport } from '../utils/nearViewport';

/**
 * Copia liviana de `src` para pintarla en el editor, o `null` mientras no está
 * lista o el elemento queda lejos de la pantalla. Al alejarse se desmonta la
 * imagen y el navegador puede soltar su memoria; la copia sigue en caché, así
 * que al volver aparece enseguida. Cambiar `attempt` la vuelve a pedir.
 */
export function usePhotoPreview(ref: RefObject<Element | null>, src: string, attempt = 0): string | null {
  const [near, setNear] = useState(false);
  const [preview, setPreview] = useState<{ for: string; attempt: number; url: string } | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return watchNearViewport(el, setNear);
  }, [ref]);

  useEffect(() => {
    if (!near || !src) return;
    let cancelled = false;
    const promise = getPhotoPreview(src);
    void promise.then(url => { if (!cancelled) setPreview({ for: src, attempt, url }); });
    return () => { cancelled = true; releasePhotoPreview(src, promise); };
  }, [near, src, attempt]);

  return near && preview && preview.for === src && preview.attempt === attempt ? preview.url : null;
}
