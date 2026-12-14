// ============================================================================
// Crop gestures
// ============================================================================
// Matemática pura del editor de página 2.0: mover (pan), acercar (zoom) y
// centrar el encuadre de una foto dentro de su marco, a partir de gestos en
// píxeles de pantalla.
//
// El recorte se guarda igual que siempre (ver ImageCropper / CropModal):
//   x, y  → punto de la imagen que queda en el centro del marco, en % del
//           recuadro "cover" (la imagen escalada para cubrir el marco a zoom 1)
//   zoom  → escala sobre ese recuadro "cover"
// Así el resultado no depende del tamaño en pantalla: lo que se ajusta en el
// editor, sea del tamaño que sea, es lo que se imprime.
// ============================================================================

import { getCoverDimensions, getMinZoom } from './cropMath';

export interface Crop {
  x: number;
  y: number;
  zoom: number;
  rotation?: number;
}

/** Tamaño del marco en pantalla y tamaño natural de la imagen que lo llena. */
export interface CropGeometry {
  frameW: number;
  frameH: number;
  imgW: number;
  imgH: number;
}

export const MAX_ZOOM = 5;
export const DEFAULT_EDIT_CROP: Required<Crop> = { x: 50, y: 50, zoom: 1, rotation: 0 };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const isValidGeometry = (g: CropGeometry | null | undefined): g is CropGeometry =>
  !!g && g.frameW > 0 && g.frameH > 0 && g.imgW > 0 && g.imgH > 0;

/** Zoom con el que la foto completa entra en el marco (puede dejar blanco). */
export function minZoomFor(g: CropGeometry): number {
  return getMinZoom(g.frameW, g.frameH, g.imgW, g.imgH);
}

/** Recorte completo, con los valores por defecto donde falten. */
export function normalizeCrop(c?: Partial<Crop> | null): Required<Crop> {
  return {
    x: typeof c?.x === 'number' ? c.x : 50,
    y: typeof c?.y === 'number' ? c.y : 50,
    zoom: typeof c?.zoom === 'number' ? c.zoom : 1,
    rotation: typeof c?.rotation === 'number' ? c.rotation : 0,
  };
}

/**
 * Desplaza la foto `dxPx`,`dyPx` píxeles de pantalla (lo que se arrastró el
 * dedo o el ratón). Tiene en cuenta el giro y el zoom: la foto sigue al dedo.
 */
export function panCrop(start: Crop, dxPx: number, dyPx: number, g: CropGeometry): Required<Crop> {
  const c = normalizeCrop(start);
  if (!isValidGeometry(g)) return c;
  const { Rw, Rh } = getCoverDimensions(g.frameW, g.frameH, g.imgW, g.imgH);

  const theta = (-c.rotation * Math.PI) / 180;
  const rotDx = dxPx * Math.cos(theta) - dyPx * Math.sin(theta);
  const rotDy = dxPx * Math.sin(theta) + dyPx * Math.cos(theta);

  const localDx = -rotDx / c.zoom;
  const localDy = -rotDy / c.zoom;

  return {
    ...c,
    x: clamp(c.x + (localDx / Rw) * 100, 0, 100),
    y: clamp(c.y + (localDy / Rh) * 100, 0, 100),
  };
}

/** Fija el zoom, respetando el mínimo de la foto y el máximo del editor. */
export function setCropZoom(start: Crop, zoom: number, g: CropGeometry | null): Required<Crop> {
  const c = normalizeCrop(start);
  const min = isValidGeometry(g) ? minZoomFor(g) : 0.1;
  return { ...c, zoom: clamp(zoom, min, MAX_ZOOM) };
}

/** Multiplica el zoom actual (rueda del ratón, pellizco, zoom vinculado). */
export function scaleCropZoom(start: Crop, factor: number, g: CropGeometry | null): Required<Crop> {
  const c = normalizeCrop(start);
  return setCropZoom(c, c.zoom * factor, g);
}

/** Mueve el encuadre en % (flechas del teclado). */
export function nudgeCrop(start: Crop, dxPct: number, dyPct: number): Required<Crop> {
  const c = normalizeCrop(start);
  return { ...c, x: clamp(c.x + dxPct, 0, 100), y: clamp(c.y + dyPct, 0, 100) };
}

/** Redondeo con el que se guarda (el mismo que aplicaba CropModal). */
export function roundCrop(c: Crop): Required<Crop> {
  const n = normalizeCrop(c);
  return {
    x: parseFloat(n.x.toFixed(2)),
    y: parseFloat(n.y.toFixed(2)),
    zoom: parseFloat(n.zoom.toFixed(2)),
    rotation: n.rotation,
  };
}

export function cropsEqual(a: Crop | undefined, b: Crop | undefined): boolean {
  const x = roundCrop(a ?? DEFAULT_EDIT_CROP);
  const y = roundCrop(b ?? DEFAULT_EDIT_CROP);
  return x.x === y.x && x.y === y.y && x.zoom === y.zoom && x.rotation === y.rotation;
}
