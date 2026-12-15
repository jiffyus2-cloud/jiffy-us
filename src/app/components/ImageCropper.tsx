import React, { useRef, useState, useLayoutEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { getCoverDimensions } from '../utils/cropMath';

interface ImageCropperProps {
  src: string;
  /** Posición central y zoom {x, y, zoom, rotation} provisto por Jiffy */
  position: { x: number; y: number; zoom: number; rotation?: number };
  alt?: string;
  onError?: (src: string) => void;
  /** Elegir otra foto para este marco. */
  onRetry?: (src: string) => void;
  /** Volver a cargar la misma foto. */
  onReload?: () => void;
  onLoad?: () => void;
}

export default function ImageCropper({ src, position, alt = "Photo", onError, onRetry, onReload, onLoad }: ImageCropperProps) {
  const { x = 50, y = 50, zoom = 1, rotation = 0 } = position || {};

  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ opacity: 0 });
  const [hasError, setHasError] = useState(false);

  useLayoutEffect(() => {
    setHasError(false);
    setStyle({ opacity: 0 });

    const container = containerRef.current;
    const img = imgRef.current;
    if (!container || !img) return;

    container.removeAttribute('data-ready');

    // Todo en PORCENTAJES del marco: solo importa la proporción del marco y
    // de la foto, no su tamaño en píxeles. Así, si el marco cambia de tamaño
    // (la página termina de acomodarse al abrir el editor, se gira el móvil…)
    // la foto escala con él en el mismo cuadro, sin esperar a remedirla: antes
    // quedaba un cuadro desplazada 1–2 px y luego «saltaba» a su sitio.
    let lastKey = '';
    const updateStyle = () => {
      const Cw = container.offsetWidth;
      const Ch = container.offsetHeight;
      const Iw = img.naturalWidth;
      const Ih = img.naturalHeight;

      if (Cw === 0 || Ch === 0 || Iw === 0 || Ih === 0) return;

      const { Rw, Rh } = getCoverDimensions(Cw, Ch, Iw, Ih);
      // Redondeo fino: el redondeo de offsetWidth/Height a enteros no debe
      // producir cambios que nadie ve y que solo provocan otro render.
      const pct = (n: number) => Math.round(n * 1000) / 1000;
      const wPct = pct((Rw / Cw) * 100);
      const hPct = pct((Rh / Ch) * 100);
      const leftPct = pct(50 - (x / 100) * wPct);
      const topPct = pct(50 - (y / 100) * hPct);

      const key = `${wPct}|${hPct}|${leftPct}|${topPct}`;
      if (key !== lastKey) {
        lastKey = key;
        setStyle({
          position: 'absolute',
          width: `${wPct}%`,
          height: `${hPct}%`,
          left: `${leftPct}%`,
          top: `${topPct}%`,
          transform: `rotate(${rotation}deg) scale(${zoom})`,
          transformOrigin: `${x}% ${y}%`,
          maxWidth: 'none',
          maxHeight: 'none',
          opacity: 1,
        });
      }
      container.setAttribute('data-ready', 'true');
    };

    let cancelled = false;

    const tryUpdate = (): boolean => {
      if (cancelled) return true;
      if (img.complete && img.naturalWidth > 0) {
        updateStyle();
        return true;
      }
      return false;
    };

    img.addEventListener('load', updateStyle);

    // Red de seguridad. Este efecto arranca siempre en `opacity: 0` y solo la
    // restaura en `load`; si el evento ya se había disparado antes de montar el
    // listener (imagen en caché, o React reutilizando el <img> tras reordenar y
    // cambiando solo el src), la foto se quedaba invisible aunque el estado
    // fuese correcto — "la foto desapareció de la página".
    if (!tryUpdate()) {
      let attempts = 0;
      const poll = () => {
        if (cancelled || attempts++ > 60) return;
        if (!tryUpdate()) requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }

    const observer = new ResizeObserver(updateStyle);
    observer.observe(container);

    return () => {
      cancelled = true;
      observer.disconnect();
      img.removeEventListener('load', updateStyle);
    };
  }, [x, y, zoom, rotation, src]);

  return (
    <div ref={containerRef} data-image-cropper data-crop={JSON.stringify({ x, y, zoom, rotation })} className="w-full h-full overflow-hidden bg-white relative">
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className="absolute pointer-events-none"
        style={style}
        onLoad={onLoad}
        onError={() => {
          setHasError(true);
          // No hay más nada que pintar: marcar como error de una vez para que la
          // exportación PDF no espere en vano y, sobre todo, no capture la foto
          // en blanco como si estuviera lista (reintenta o cancela ese PDF).
          containerRef.current?.setAttribute('data-ready', 'error');
          onError?.(src);
        }}
      />
      {hasError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-200 gap-1 z-10">
          <AlertTriangle className="text-orange-400" size={20} />
          <span className="text-[10px] text-gray-500 text-center px-1 leading-tight">No se cargó</span>
          {onReload && (
            <button
              onPointerDown={e => e.stopPropagation()}
              onClick={e => { e.stopPropagation(); onReload(); }}
              className="mt-1 text-[10px] bg-white border border-gray-300 rounded px-2 py-0.5 text-gray-600 active:bg-gray-50"
            >
              ↻ Reintentar
            </button>
          )}
          {onRetry && (
            <button
              onClick={() => onRetry(src)}
              className="mt-1 text-[10px] bg-white border border-gray-300 rounded px-2 py-0.5 text-gray-600 active:bg-gray-50"
            >
              ↺ Reemplazar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
