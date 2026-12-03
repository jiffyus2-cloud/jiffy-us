// ============================================================================
// Cola de guardados con vigilancia de inactividad
// ============================================================================
// Las escrituras del pedido se ejecutan ESTRICTAMENTE en serie (ver Creator.tsx):
// dos guardados en paralelo sobre el mismo documento podían pisarse y borrar
// fotos. El riesgo de una cola en serie es que un guardado colgado (Firestore
// esperando a una red que no vuelve, una subida a Storage reintentando durante
// minutos) bloquea a todos los que vienen detrás, y el botón "Guardar borrador"
// se queda cargando para siempre.
//
// Por eso cada tarea corre con un vigilante: si pasa `idleTimeoutMs` sin señal
// de avance (`heartbeat`), la tarea se da por perdida, su llamante recibe
// `SaveTimeoutError`, la cola sigue con la siguiente y la señal `signal` queda
// abortada para que la tarea abandonada NO llegue a escribir el pedido cuando
// por fin despierte (escribiría datos más viejos que el guardado siguiente).
// ============================================================================

/** El guardado no avanzó a tiempo y se abandonó. Nada se escribió después. */
export class SaveTimeoutError extends Error {
  constructor() {
    super('El guardado no avanzó a tiempo y se canceló');
    this.name = 'SaveTimeoutError';
  }
}

/** Lanzado por una tarea abandonada al llegar al punto de escritura. */
export class SaveCancelledError extends Error {
  constructor() {
    super('Guardado cancelado antes de escribir');
    this.name = 'SaveCancelledError';
  }
}

export interface SaveTaskContext {
  /** Se aborta cuando la tarea se abandona por inactividad. */
  signal: AbortSignal;
  /** Avisa de que la tarea sigue avanzando (reinicia el vigilante). */
  heartbeat: () => void;
}

export interface EnqueueOptions<T> {
  /** Si otra tarea se encoló detrás, esta se salta (autoguardados). */
  coalescable?: boolean;
  onSkip?: () => T;
  /** Se llama justo cuando la tarea empieza a ejecutarse (sale de la espera). */
  onStart?: () => void;
}

export function createSaveQueue(opts: { idleTimeoutMs: number }) {
  let tail: Promise<unknown> = Promise.resolve();
  let seq = 0;
  let pending = 0;

  const runWithWatchdog = <T,>(task: (ctx: SaveTaskContext) => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const arm = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          controller.abort();
          reject(new SaveTimeoutError());
        }, opts.idleTimeoutMs);
      };
      arm();
      let promise: Promise<T>;
      try {
        promise = task({
          signal: controller.signal,
          heartbeat: () => { if (!controller.signal.aborted) arm(); },
        });
      } catch (e) {
        promise = Promise.reject(e);
      }
      promise.then(
        v => { clearTimeout(timer); resolve(v); },
        e => { clearTimeout(timer); reject(e); },
      );
    });

  const enqueue = <T,>(
    task: (ctx: SaveTaskContext) => Promise<T>,
    o?: EnqueueOptions<T>,
  ): Promise<T> => {
    const ticket = ++seq;
    pending++;
    const start = (): Promise<T> => {
      // Un autoguardado que ya fue superado por otro posterior no aporta nada.
      if (o?.coalescable && ticket !== seq) {
        return Promise.resolve(o.onSkip ? o.onSkip() : (undefined as unknown as T));
      }
      o?.onStart?.();
      return runWithWatchdog(task);
    };
    // Encadenar aunque el guardado anterior haya fallado.
    const run = tail.then(start, start);
    const settle = () => { pending--; };
    tail = run.then(settle, settle);
    return run;
  };

  return {
    enqueue,
    /** ¿Hay algún guardado en curso o esperando? */
    isBusy: () => pending > 0,
  };
}

/** Rechaza con `SaveTimeoutError` si `promise` no termina en `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new SaveTimeoutError()), ms);
    promise.then(
      v => { clearTimeout(timer); resolve(v); },
      e => { clearTimeout(timer); reject(e); },
    );
  });
}

/** El navegador sabe con certeza que no hay red (`onLine` solo es fiable en falso). */
export const isDefinitelyOffline = (): boolean =>
  typeof navigator !== 'undefined' && navigator.onLine === false;
