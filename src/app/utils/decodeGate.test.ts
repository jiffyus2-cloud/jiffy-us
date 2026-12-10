import { describe, expect, it } from 'vitest';
import { createDecodeGate, decodeLimit } from './decodeGate';

const run = async (limit: number, n: number) => {
  const gate = createDecodeGate(() => limit);
  let active = 0, max = 0;
  const done: number[] = [];
  await Promise.all(Array.from({ length: n }, (_, i) => gate(async () => {
    active++; max = Math.max(max, active);
    await new Promise(r => setTimeout(r, 2));
    active--; done.push(i);
  })));
  return { max, done };
};

describe('turno de decodificación', () => {
  it('nunca supera el límite y termina todas', async () => {
    const one = await run(1, 6);
    expect(one.max).toBe(1);
    expect(one.done).toEqual([0, 1, 2, 3, 4, 5]);
    expect((await run(3, 9)).max).toBe(3);
  });

  it('una tarea que falla libera su turno', async () => {
    const gate = createDecodeGate(() => 1);
    await expect(gate(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await gate(async () => 'sigue')).toBe('sigue');
  });

  it('lo urgente pasa delante de lo que ya esperaba', async () => {
    const gate = createDecodeGate(() => 1);
    const order: string[] = [];
    const job = (name: string, urgent = false) => gate(async () => { order.push(name); }, { urgent });
    await Promise.all([job('a'), job('b'), job('c'), job('pantalla', true)]);
    expect(order).toEqual(['a', 'pantalla', 'b', 'c']);
  });

  it('en teléfonos y tabletas va de una en una', () => {
    expect(decodeLimit({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(1);
    expect(decodeLimit({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) Mobile' })).toBe(1);
    expect(decodeLimit({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', maxTouchPoints: 5 })).toBe(1);
    expect(decodeLimit({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 10 })).toBe(3);
  });
});
