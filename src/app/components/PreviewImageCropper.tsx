import { useRef } from 'react';
import ImageCropper from './ImageCropper';
import { usePhotoPreview } from '../hooks/usePhotoPreview';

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
 * No se usa en el PDF ni en el visor del pedido: allí manda el original.
 */
export default function PreviewImageCropper({ src, position, alt, onError, onRetry }: PreviewImageCropperProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const ready = usePhotoPreview(wrapperRef, src);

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
