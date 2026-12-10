import { useRef } from 'react';
import { usePhotoPreview } from '../hooks/usePhotoPreview';

interface PhotoThumbProps {
  /** URL original de la foto. */
  src: string;
  alt?: string;
  className?: string;
  onError?: () => void;
}

/**
 * `<img>` para ventanas y listas del editor: pinta la copia liviana de la foto
 * en vez del archivo original (ver utils/photoPreview).
 */
export default function PhotoThumb({ src, alt = '', className, onError }: PhotoThumbProps) {
  const ref = useRef<HTMLImageElement>(null);
  const preview = usePhotoPreview(ref, src);
  return <img ref={ref} src={preview ?? undefined} alt={preview ? alt : ''} className={className} onError={preview ? onError : undefined} />;
}
