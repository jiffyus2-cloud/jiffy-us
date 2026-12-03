import { describe, it, expect, vi, afterEach } from 'vitest';
import { createSaveQueue, withTimeout, SaveTimeoutError } from './saveQueue';

afterEach(() => { vi.useRealTimers(); });

const never = () => new Promise<never>(() => {});

describe('createSaveQueue', () => {
  it('ejecuta las tareas en serie', async () => {
    const q = createSaveQueue({ idleTimeoutMs: 1000 });
    const order: string[] = [];
    let releaseA!: () => void;
    const a = q.enqueue(async () => { order.push('a:start'); await new Promise<void>(r => { releaseA = r; }); order.push('a:end'); });
    const b = q.enqueue(async () => { order.push('b'); });
    await Promise.resolve(); await Promise.resolve();
    expect(order).toEqual(['a:start']);
    releaseA();
    await Promise.all([a, b]);
    expect(order).toEqual(['a:start', 'a:end', 'b']);
  });

  it('una tarea colgada se abandona por inactividad y libera la cola', async () => {
    vi.useFakeTimers();
    const q = createSaveQueue({ idleTimeoutMs: 1000 });
    let signal!: AbortSignal;
    const hung = q.enqueue(ctx => { signal = ctx.signal; return never(); });
    const next = q.enqueue(async () => 'ok');
    const hungResult = hung.catch(e => e);
    expect(q.isBusy()).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await hungResult).toBeInstanceOf(SaveTimeoutError);
    expect(signal.aborted).toBe(true);
    await expect(next).resolves.toBe('ok');
    expect(q.isBusy()).toBe(false);
  });

  it('el latido mantiene viva una tarea que avanza', async () => {
    vi.useFakeTimers();
    const q = createSaveQueue({ idleTimeoutMs: 1000 });
    const p = q.enqueue(async ({ heartbeat }) => {
      for (let i = 0; i < 5; i++) {
        await new Promise(r => setTimeout(r, 800));
        heartbeat();
      }
      return 'done';
    });
    await vi.advanceTimersByTimeAsync(4000);
    await expect(p).resolves.toBe('done');
  });

  it('sigue con la siguiente aunque la anterior falle', async () => {
    const q = createSaveQueue({ idleTimeoutMs: 1000 });
    const a = q.enqueue(async () => { throw new Error('x'); });
    const b = q.enqueue(async () => 2);
    await expect(a).rejects.toThrow('x');
    await expect(b).resolves.toBe(2);
  });

  it('salta los autoguardados superados y avisa al empezar', async () => {
    const q = createSaveQueue({ idleTimeoutMs: 1000 });
    const started: string[] = [];
    let release!: () => void;
    const first = q.enqueue(() => new Promise<void>(r => { release = r; }));
    const auto = q.enqueue(async () => 'auto', { coalescable: true, onSkip: () => 'skipped', onStart: () => started.push('auto') });
    const manual = q.enqueue(async () => 'manual', { onStart: () => started.push('manual') });
    await Promise.resolve(); await Promise.resolve();
    release();
    await first;
    expect(await auto).toBe('skipped');
    expect(await manual).toBe('manual');
    expect(started).toEqual(['manual']);
  });
});

describe('withTimeout', () => {
  it('rechaza si la promesa no termina a tiempo', async () => {
    vi.useFakeTimers();
    const p = withTimeout(never(), 500).catch(e => e);
    await vi.advanceTimersByTimeAsync(500);
    expect(await p).toBeInstanceOf(SaveTimeoutError);
  });

  it('devuelve el valor si llega a tiempo', async () => {
    await expect(withTimeout(Promise.resolve(3), 500)).resolves.toBe(3);
  });
});
