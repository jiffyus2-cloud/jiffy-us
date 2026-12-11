import { useEffect, useRef } from 'react';
import { PHOTO_EXT_ACCEPT } from '../utils/imageUtils';

const PHOTO_EXTENSIONS = PHOTO_EXT_ACCEPT.split(',');

/** Lo mismo que deja elegir el selector de archivos (RAW incluido, que llega sin tipo). */
export const imageFilesOf = (files: Iterable<File>): File[] =>
  Array.from(files).filter(f => PHOTO_EXTENSIONS.some(ext => f.name.toLowerCase().endsWith(ext)));

/**
 * Fotos arrastradas desde una carpeta del computador. Sin esto, Chrome abre
 * cada foto en una pestaña nueva encima del editor: con cincuenta fotos, la
 * memoria se llena y el propio Chrome descarta la pestaña del álbum.
 *
 * `onFiles`: qué hacer con las fotos; `null` si ahora no se pueden recibir
 * (se ignoran, pero el navegador tampoco las abre).
 */
export function useFileDrop(onFiles: ((files: File[]) => void) | null) {
  const handlerRef = useRef(onFiles);
  useEffect(() => { handlerRef.current = onFiles; });

  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return; // arrastres propios de la página: no son asunto de aquí
      // El guardián general (sin receptor) no anula al paso que sí las recibe.
      if (handlerRef.current) e.dataTransfer!.dropEffect = 'copy';
      else if (!e.defaultPrevented) e.dataTransfer!.dropEffect = 'none';
      e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const files = imageFilesOf(e.dataTransfer!.files);
      if (files.length > 0) handlerRef.current?.(files);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);
}
