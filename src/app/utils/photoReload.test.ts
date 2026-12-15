import { describe, expect, it } from 'vitest';
import { notifyPhotoLoaded, onPhotoLoaded, photoRetryDelay } from './photoReload';

describe('photoRetryDelay', () => {
  it('una foto guardada se reintenta tres veces, cada vez con más espera', () => {
    const delays = [0, 1, 2, 3].map(n => photoRetryDelay('https://x/a.jpg', n));
    expect(delays).toEqual([1000, 3000, 8000, null]);
  });
  it('una foto local se reintenta una vez y enseguida pasa a recuperarse de su copia', () => {
    expect(photoRetryDelay('blob:a', 0)).toBe(300);
    expect(photoRetryDelay('blob:a', 1)).toBeNull();
  });
});

it('avisa de las fotos cargadas hasta que se cancela la suscripción', () => {
  const seen: string[] = [];
  const off = onPhotoLoaded(url => seen.push(url));
  notifyPhotoLoaded('a');
  off();
  notifyPhotoLoaded('b');
  expect(seen).toEqual(['a']);
});
