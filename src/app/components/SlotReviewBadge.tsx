import { useEffect, useRef, useState } from 'react';
import { useSlotReview } from '../hooks/useSlotReview';
import { describeSlotFindings } from '../utils/slotBackground';

/**
 * Exclamación pequeña en los pedidos editables con algún marco que deja ver el
 * fondo. Las fotos que haya que medir se piden solo cuando la fila está a la
 * vista, para no descargar nada de los borradores que nadie está mirando.
 */
export default function SlotReviewBadge({ order, onClick, className = '' }: { order: any; onClick: () => void; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  const { findings } = useSlotReview(order, { measure: seen });

  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) setSeen(true);
    }, { rootMargin: '100px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);

  const label = findings.length > 0
    ? `Revisar: se ve el fondo. ${describeSlotFindings(findings, order).join('. ')}`
    : '';

  return (
    <span ref={ref} className={`inline-flex min-w-px min-h-px shrink-0 ${className}`}>
      {findings.length > 0 && (
        <button
          type="button"
          onClick={onClick}
          title={label}
          aria-label={label}
          data-testid="slot-review-badge"
          className="w-5 h-5 rounded-full bg-amber-500 hover:bg-amber-600 text-white text-xs font-black leading-none flex items-center justify-center transition-colors"
        >
          !
        </button>
      )}
    </span>
  );
}
