import { describe, it, expect } from 'vitest';
import { panCrop, scaleCropZoom, setCropZoom, nudgeCrop, roundCrop, minZoomFor, cropsEqual, MAX_ZOOM } from './cropGestures';

// Marco cuadrado de 200 px con una foto apaisada 2:1 → recuadro "cover" de 400×200.
const g = { frameW: 200, frameH: 200, imgW: 2000, imgH: 1000 };

describe('panCrop', () => {
  it('arrastrar a la derecha muestra la parte izquierda de la foto', () => {
    const c = panCrop({ x: 50, y: 50, zoom: 1 }, 40, 0, g);
    // 40 px sobre un recuadro de 400 px = 10 %
    expect(c.x).toBeCloseTo(40);
    expect(c.y).toBeCloseTo(50);
  });

  it('con zoom el mismo arrastre mueve menos el encuadre', () => {
    const c = panCrop({ x: 50, y: 50, zoom: 2 }, 40, 0, g);
    expect(c.x).toBeCloseTo(45);
  });

  it('respeta el giro de la foto', () => {
    const c = panCrop({ x: 50, y: 50, zoom: 1, rotation: 90 }, 0, 40, g);
    // Girada 90º, bajar el dedo mueve la foto en su eje x.
    expect(c.x).toBeCloseTo(40);
    expect(c.y).toBeCloseTo(50);
  });

  it('no se sale de 0..100', () => {
    expect(panCrop({ x: 5, y: 50, zoom: 1 }, 1000, 0, g).x).toBe(0);
    expect(panCrop({ x: 50, y: 95, zoom: 1 }, 0, -1000, g).y).toBe(100);
  });

  it('sin geometría válida no cambia nada', () => {
    expect(panCrop({ x: 30, y: 60, zoom: 1.5 }, 50, 50, { frameW: 0, frameH: 0, imgW: 0, imgH: 0 }))
      .toEqual({ x: 30, y: 60, zoom: 1.5, rotation: 0 });
  });
});

describe('zoom', () => {
  it('el mínimo es el que hace caber la foto completa', () => {
    expect(minZoomFor(g)).toBeCloseTo(0.5);
    expect(setCropZoom({ x: 50, y: 50, zoom: 1 }, 0.1, g).zoom).toBeCloseTo(0.5);
  });

  it('no pasa del máximo', () => {
    expect(scaleCropZoom({ x: 50, y: 50, zoom: 4 }, 3, g).zoom).toBe(MAX_ZOOM);
  });

  it('escala proporcionalmente', () => {
    expect(scaleCropZoom({ x: 50, y: 50, zoom: 1.2 }, 1.5, g).zoom).toBeCloseTo(1.8);
  });
});

describe('nudge / round / equal', () => {
  it('nudge mueve en % y limita', () => {
    expect(nudgeCrop({ x: 50, y: 50, zoom: 1 }, -1, 2)).toMatchObject({ x: 49, y: 52 });
    expect(nudgeCrop({ x: 99.5, y: 50, zoom: 1 }, 5, 0).x).toBe(100);
  });

  it('round deja 2 decimales y completa el giro', () => {
    expect(roundCrop({ x: 10.12345, y: 20.987, zoom: 1.23456 })).toEqual({ x: 10.12, y: 20.99, zoom: 1.23, rotation: 0 });
  });

  it('cropsEqual trata la falta de recorte como el recorte por defecto', () => {
    expect(cropsEqual(undefined, { x: 50, y: 50, zoom: 1 })).toBe(true);
    expect(cropsEqual({ x: 50, y: 50, zoom: 1 }, { x: 50, y: 50, zoom: 1.1 })).toBe(false);
  });
});
