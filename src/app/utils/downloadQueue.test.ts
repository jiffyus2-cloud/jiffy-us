import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDownloadQueue, type DownloadContext, type DownloadType } from './downloadQueue';

const flush = () => new Promise<void>(r => setTimeout(r, 0));

/** Trabajo que termina cuando la prueba lo dice. */
const setup = () => {
  const queue = createDownloadQueue();
  const started: string[] = [];
  const jobs: Record<string, { ctx: DownloadContext; resolve: (w?: string) => void; reject: (e: Error) => void }> = {};
  const add = (orderId: string, type: DownloadType = 'pdfs') => queue.enqueue({
    orderId, type, label: orderId,
    run: ctx => new Promise((resolve, reject) => {
      started.push(orderId);
      jobs[orderId] = { ctx, resolve: w => resolve(w), reject };
      ctx.signal.addEventListener('abort', () => reject(new Error('cancelado')));
    }),
  });
  const statuses = () => queue.getItems().map(i => `${i.orderId}:${i.status}`);
  const idOf = (orderId: string) => queue.getItems().find(i => i.orderId === orderId)!.id;
  return { queue, started, jobs, add, statuses, idOf };
};

describe('cola de descargas', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

  it('hace los trabajos de uno en uno y en orden', async () => {
    const { started, jobs, add, statuses } = setup();
    add('a'); add('b'); add('c');
    expect(statuses()).toEqual(['a:running', 'b:pending', 'c:pending']);
    jobs.a.resolve(); await flush();
    expect(started).toEqual(['a', 'b']);
    jobs.b.resolve(); await flush();
    jobs.c.resolve(); await flush();
    expect(statuses()).toEqual(['a:done', 'b:done', 'c:done']);
  });

  it('un fallo no detiene la cola y conserva el motivo', async () => {
    const { queue, jobs, add, statuses } = setup();
    add('a'); add('b');
    jobs.a.reject(new Error('faltan fotos')); await flush();
    expect(statuses()).toEqual(['a:error', 'b:running']);
    expect(queue.getItems()[0].problem).toBe('faltan fotos');
  });

  it('no duplica un pedido en cola, pero sí admite su otra descarga', () => {
    const { add, statuses } = setup();
    add('a'); add('a'); add('b'); add('b'); add('b', 'images');
    expect(statuses()).toEqual(['a:running', 'b:pending', 'b:pending']);
  });

  it('reintentar reemplaza el resultado anterior', async () => {
    const { jobs, add, statuses } = setup();
    add('a');
    jobs.a.reject(new Error('x')); await flush();
    add('a');
    expect(statuses()).toEqual(['a:running']);
  });

  it('quitar uno en espera no toca al que está en curso', () => {
    const { queue, jobs, add, statuses, idOf } = setup();
    add('a'); add('b'); add('c');
    queue.cancel(idOf('b'));
    expect(statuses()).toEqual(['a:running', 'c:pending']);
    expect(jobs.a.ctx.signal.aborted).toBe(false);
  });

  it('cancelar el que está en curso lo quita y sigue con el siguiente', async () => {
    const { queue, started, add, statuses, idOf } = setup();
    add('a'); add('b');
    queue.cancel(idOf('a'));
    expect(started).toEqual(['a']); // b espera a que a se detenga de verdad
    await flush();
    expect(statuses()).toEqual(['b:running']);
  });

  it('cancelar todo vacía la cola', async () => {
    const { queue, started, add } = setup();
    add('a'); add('b');
    queue.cancelAll(); await flush();
    expect(queue.getItems()).toEqual([]);
    expect(started).toEqual(['a']);
  });

  it('guarda el aviso de una descarga incompleta y limpia solo lo terminado', async () => {
    const { queue, jobs, add, statuses } = setup();
    add('a'); add('b');
    jobs.a.resolve('falta la portada'); await flush();
    expect(queue.getItems()[0]).toMatchObject({ status: 'done', problem: 'falta la portada' });
    queue.clearFinished();
    expect(statuses()).toEqual(['b:running']);
  });
});
