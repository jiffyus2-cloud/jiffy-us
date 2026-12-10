/**
 * Turno para decodificar fotos a tamaño completo.
 *
 * Una foto de iPhone (12–48 MP) ocupa 50–190 MB mientras está decodificada.
 * El editor lo hace por tres caminos independientes —vistas previas, comprobar
 * que cada foto se lee antes de subirla (hasta 3 a la vez) y comprobar las ya
 * guardadas—, y coincidían justo cuando el autoguardado corría mientras el
 * cliente editaba. En un teléfono ese pico basta para que el navegador mate la
 * pestaña y la vuelva a cargar. Todos pasan por aquí: en móvil, una a la vez.
 */

type Nav = { userAgent?: string; maxTouchPoints?: number };

/** Cuántas fotos completas se pueden decodificar a la vez en este dispositivo. */
export function decodeLimit(nav: Nav | undefined = typeof navigator === 'undefined' ? undefined : navigator): number {
  const ua = nav?.userAgent ?? '';
  const isPhoneOrTablet =
    /iPad|iPhone|iPod|Android|Mobile/i.test(ua) ||
    (/Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1); // iPadOS se presenta como Mac
  return isPhoneOrTablet ? 1 : 3;
}

export function createDecodeGate(limit: () => number) {
  let active = 0;
  const waiting: Array<() => void> = [];

  const release = () => {
    active--;
    waiting.shift()?.();
  };

  /** `urgent`: lo que el cliente está mirando pasa delante de las comprobaciones de subida. */
  return async function withSlot<T>(task: () => Promise<T>, opts: { urgent?: boolean } = {}): Promise<T> {
    // `while` y no `if`: entre que se libera el turno y esto se reanuda, otra
    // petición nueva pudo ocuparlo.
    while (active >= Math.max(1, limit())) {
      await new Promise<void>(resolve => (opts.urgent ? waiting.unshift(resolve) : waiting.push(resolve)));
    }
    active++;
    try {
      return await task();
    } finally {
      release();
    }
  };
}

/** Turno compartido por toda la app. No anidar: una tarea no debe pedir otro turno. */
export const withDecodeSlot = createDecodeGate(() => decodeLimit());
