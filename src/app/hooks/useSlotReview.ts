import { useEffect, useMemo, useState } from 'react';
import { getImageAspect } from '../utils/imageAspect';
import { inspectOrderSlots, resolvePendingSlots, type SlotFinding } from '../utils/slotBackground';

export interface SlotReview {
  findings: SlotFinding[];
  /** Fotos cuyo tamaño no se pudo leer: no se sabe si llenan su marco. */
  unknown: number;
  checking: boolean;
}

/**
 * Marcos del pedido que dejan ver el fondo. Lo que se sabe sin descargar nada
 * sale de inmediato; las fotos que hay que medir esperan a que `measure` lo pida.
 */
export function useSlotReview(order: any, { enabled = true, measure = true } = {}): SlotReview {
  const inspection = useMemo(
    () => (enabled && order ? inspectOrderSlots(order) : { findings: [], pending: [] }),
    [order, enabled],
  );
  const [resolved, setResolved] = useState<{ of: object; findings: SlotFinding[]; unknown: number } | null>(null);

  useEffect(() => {
    if (!measure || inspection.pending.length === 0) return;
    let cancelled = false;
    resolvePendingSlots(inspection.pending, getImageAspect).then(result => {
      if (!cancelled) setResolved({ of: inspection, ...result });
    });
    return () => { cancelled = true; };
  }, [inspection, measure]);

  // Un resultado de la versión anterior del pedido no vale para esta.
  const current = resolved?.of === inspection ? resolved : null;
  return useMemo(() => ({
    findings: current ? [...inspection.findings, ...current.findings] : inspection.findings,
    unknown: current?.unknown ?? 0,
    checking: inspection.pending.length > 0 && !current,
  }), [inspection, current]);
}
