// ============================================================================
// COLA DE DESCARGAS DEL PANEL (PDF de impresión e imágenes + Excel)
// ============================================================================
// Generar un PDF consume mucha memoria, así que los trabajos van de uno en uno,
// en el orden en que se pidieron. Un fallo queda anotado en su fila (con
// reintento) y la cola sigue con el siguiente: nada de alert(), que la frenaría.
//
// La cola vive fuera de React para que siga avanzando si el administrador entra
// al editor y vuelve al panel. No sobrevive a recargar o cerrar la pestaña.

import { useSyncExternalStore } from 'react';

export type DownloadType = 'pdfs' | 'images';
export type DownloadStatus = 'pending' | 'running' | 'done' | 'error';

export interface DownloadContext {
  signal: AbortSignal;
  onProgress: (progress: number) => void;
  onNote: (note: string | null) => void;
}

/** Devuelve un aviso si la descarga salió, pero incompleta. */
export type DownloadRunner = (ctx: DownloadContext) => Promise<string | null | void>;

export interface DownloadRequest {
  orderId: string;
  type: DownloadType;
  label: string;
  run: DownloadRunner;
}

export interface DownloadItem extends DownloadRequest {
  id: string;
  status: DownloadStatus;
  progress: number;
  /** Aviso en curso: modo cuidadoso, reintentos, comprobación de fotos. */
  note: string | null;
  /** Motivo del fallo, o qué faltó si terminó incompleta. */
  problem: string | null;
  cancelling: boolean;
}

export const isActiveDownload = (item: DownloadItem) => item.status === 'pending' || item.status === 'running';

export function createDownloadQueue() {
  let items: readonly DownloadItem[] = [];
  let controller: AbortController | null = null;
  let nextId = 1;
  const listeners = new Set<() => void>();

  const set = (next: readonly DownloadItem[]) => {
    items = next;
    listeners.forEach(l => l());
  };
  const patch = (id: string, changes: Partial<DownloadItem>) =>
    set(items.map(i => (i.id === id ? { ...i, ...changes } : i)));

  const runNext = async (): Promise<void> => {
    if (controller) return;
    const item = items.find(i => i.status === 'pending');
    if (!item) return;

    const current = new AbortController();
    controller = current;
    patch(item.id, { status: 'running' });
    try {
      const warning = await item.run({
        signal: current.signal,
        onProgress: progress => { if (!current.signal.aborted) patch(item.id, { progress }); },
        onNote: note => { if (!current.signal.aborted) patch(item.id, { note }); },
      });
      patch(item.id, { status: 'done', progress: 100, note: null, problem: warning || null });
    } catch (err) {
      if (current.signal.aborted) {
        set(items.filter(i => i.id !== item.id));
      } else {
        console.error(`[Descargas] ${item.label}:`, err);
        const problem = (err instanceof Error ? err.message : String(err)) || 'Error desconocido';
        patch(item.id, { status: 'error', note: null, problem });
      }
    } finally {
      controller = null;
    }
    void runNext();
  };

  const cancel = (id: string) => {
    const item = items.find(i => i.id === id);
    if (item?.status === 'pending') {
      set(items.filter(i => i.id !== id));
    } else if (item?.status === 'running') {
      // El trabajo se detiene al terminar la página en curso; hasta entonces no
      // empieza el siguiente, para no tener dos generaciones a la vez en memoria.
      patch(id, { cancelling: true, note: null });
      controller?.abort();
    }
  };

  return {
    getItems: () => items,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Añade al final. Si ese pedido ya está esperando o en curso, no lo duplica. */
    enqueue: (request: DownloadRequest) => {
      const same = (i: DownloadItem) => i.orderId === request.orderId && i.type === request.type;
      if (items.some(i => same(i) && isActiveDownload(i) && !i.cancelling)) return;
      const item: DownloadItem = {
        ...request, id: String(nextId++), status: 'pending', progress: 0, note: null, problem: null, cancelling: false,
      };
      // El resultado anterior de la misma descarga ya no interesa.
      set([...items.filter(i => !same(i) || isActiveDownload(i)), item]);
      void runNext();
    },
    cancel,
    /** Quita lo que espera y detiene lo que está en curso. */
    cancelAll: () => {
      set(items.filter(i => i.status !== 'pending'));
      const running = items.find(i => i.status === 'running');
      if (running) cancel(running.id);
    },
    clearFinished: () => set(items.filter(isActiveDownload)),
  };
}

export const downloadQueue = createDownloadQueue();

export const useDownloadQueue = (): readonly DownloadItem[] =>
  useSyncExternalStore(downloadQueue.subscribe, downloadQueue.getItems);

// Recargar o cerrar la pestaña pierde la cola: el navegador pide confirmación.
if (typeof window !== 'undefined') {
  const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
  let attached = false;
  downloadQueue.subscribe(() => {
    const active = downloadQueue.getItems().some(isActiveDownload);
    if (active === attached) return;
    attached = active;
    if (active) window.addEventListener('beforeunload', warn);
    else window.removeEventListener('beforeunload', warn);
  });
}
