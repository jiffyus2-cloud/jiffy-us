import { describe, expect, it } from 'vitest';
import { getSpineWidthCm } from './albumSpine';

describe('getSpineWidthCm', () => {
  it('cumple la ecuación del taller: 0,014 × hojas + 0,5 (1 hoja = 2 páginas)', () => {
    expect(getSpineWidthCm(40)).toBe(0.78);
    expect(getSpineWidthCm(42)).toBe(0.794);
    expect(getSpineWidthCm(80)).toBe(1.06);
    expect(getSpineWidthCm(160)).toBe(1.62);
  });

  it('no tiene topes: sigue la ecuación por debajo de las 40 base y por encima de 160', () => {
    expect(getSpineWidthCm(20)).toBe(0.64);
    expect(getSpineWidthCm(300)).toBe(2.6);
  });

  it('una página impar ocupa su propia hoja', () => {
    expect(getSpineWidthCm(41)).toBe(getSpineWidthCm(42));
  });

  it('sin páginas todavía usa las 40 base', () => {
    expect(getSpineWidthCm()).toBe(0.78);
    expect(getSpineWidthCm(null)).toBe(0.78);
    expect(getSpineWidthCm(0)).toBe(0.78);
  });
});
