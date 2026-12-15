import { useEffect, useRef, useState } from 'react';
import ImageCropper from './ImageCropper';
import { usePhotoPreview } from '../hooks/usePhotoPreview';
import { forgetPhotoPreview } from '../utils/photoPreview';
import { isRemotePhoto, notifyPhotoLoaded, onReloadFailedPhotos, photoRetryDelay } from '../utils/photoReload';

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
 * pantalla; cuando se aleja, la suelta. Así un álbum de cientos de fotos no
 * mantiene cientos de imágenes en memoria, que es lo que tumbaba la página en
 * iPhone.
 *
 * Si la foto falla se reintenta sola (ver utils/photoReload) y solo entonces se
 * muestra «No se cargó» y se avisa con `onError`.
 *
 * No se usa en el PDF ni en el visor del pedido: allí manda el original.
 */
export default function PreviewImageCropper(props: PreviewImageCropperProps) {
  // Otra foto en el mismo marco empieza de cero, sin los reintentos de la anterior.
  return <RetryingCropper key={props.src} {...props} />;
}

function RetryingCropper({ src, position, alt, onError, onRetry }: PreviewImageCropperProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  // `attempt` identifica cada carga; `retries`, los reintentos automáticos gastados.
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<'ok' | 'waiting' | 'failed'>('ok');
  const retriesRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ready = usePhotoPreview(wrapperRef, src, attempt);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const loadAgain = () => {
    setStatus('ok');
    setAttempt(n => n + 1);
  };
  const reload = () => {
    retriesRef.current = 0;
    loadAgain();
  };

  useEffect(() => (status === 'failed' ? onReloadFailedPhotos(reload) : undefined), [status]);

  const handleError = (shownUrl: string) => {
    forgetPhotoPreview(src, shownUrl);
    const delay = photoRetryDelay(src, retriesRef.current);
    if (delay === null) {
      setStatus('failed');
      onError?.(src);
      return;
    }
    retriesRef.current++;
    setStatus('waiting');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(loadAgain, delay);
  };

  return (
    <div ref={wrapperRef} className="w-full h-full">
      {ready && status !== 'waiting' ? (
        <ImageCropper
          key={attempt}
          src={ready}
          position={position}
          alt={alt}
          onError={handleError}
          onLoad={() => { retriesRef.current = 0; notifyPhotoLoaded(src); }}
          onReload={isRemotePhoto(src) ? reload : undefined}
          onRetry={onRetry ? () => onRetry(src) : undefined}
        />
      ) : (
        <div className="w-full h-full bg-gray-100 animate-pulse" />
      )}
    </div>
  );
}
