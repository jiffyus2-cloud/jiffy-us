import { useEffect, useRef, useState } from 'react';
import ImageCropper from './ImageCropper';
import { getPhotoPreview } from '../utils/photoPreview';

interface PreviewImageCropperProps {
  /** URL original de la foto: la que se guarda, se sube y se imprime. */
  src: string;
  position: { x: number; y: number; zoom: number; rotation?: number };
  alt?: string;
  /** Reciben siempre la URL ORIGINAL, nunca la de la vista previa. */
  onError?: (src: string) => void;
  onRetry?: (src: string) => void;
}

/**
 * `ImageCropper` para el editor: muestra una copia liviana de la foto (ver
 * utils/photoPreview) y solo la prepara cuando el marco se acerca a la
 * pantalla. Así un álbum de cientos de fotos no decodifica cientos de
 * originales a la vez, que es lo que tumbaba la página en iPhone.
 *
 * No se usa en el PDF ni en el visor del pedido: allí manda el original.
 */
export default function PreviewImageCropper({ src, position, alt, onError, onRetry }: PreviewImageCropperProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [preview, setPreview] = useState<{ for: string; url: string } | null>(null);

  useEffect(() => {
    if (visible) return;
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '800px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || !src) return;
    let cancelled = false;
    void getPhotoPreview(src).then(url => { if (!cancelled) setPreview({ for: src, url }); });
    return () => { cancelled = true; };
  }, [visible, src]);

  const ready = preview && preview.for === src ? preview.url : null;

  return (
    <div ref={wrapperRef} className="w-full h-full">
      {ready ? (
        <ImageCropper
          src={ready}
          position={position}
          alt={alt}
          onError={onError ? () => onError(src) : undefined}
          onRetry={onRetry ? () => onRetry(src) : undefined}
        />
      ) : (
        <div className="w-full h-full bg-gray-100 animate-pulse" />
      )}
    </div>
  );
}
