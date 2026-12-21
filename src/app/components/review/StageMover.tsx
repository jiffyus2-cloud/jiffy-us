import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { moveOrderStage, OrderStageChangedError } from '../../../services/orderService';
import { ORDER_STAGES, orderStage, type OrderStage, type StageChange } from '../../utils/orderStage';
import { reviewStatusLabel, toIsoDate } from '../../utils/orderReview';

interface StageMoverProps {
  order: any;
  onMoved: (order: any) => void;
}

const EXPLAIN: Record<OrderStage, string> = {
  pagado: 'El diseño se podrá volver a editar desde el panel, y el cliente también podrá cambiarlo desde su cuenta.',
  en_produccion: 'Aparecerá en la columna «En Producción» del panel. El diseño sigue bloqueado para el cliente.',
  enviado: 'Aparecerá en la columna «Enviado» del panel.',
  entregado: 'Quedará como entregado con la fecha de hoy.',
};

const formatDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
};

/** Cambia la etapa del pedido, hacia delante o hacia atrás. Es lo único que el modo de revisión escribe. */
const StageMover: React.FC<StageMoverProps> = ({ order, onMoved }) => {
  const [moving, setMoving] = useState<OrderStage | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const current = orderStage(order.status);
  const history: StageChange[] = Array.isArray(order.stageHistory) ? order.stageHistory : [];

  const move = async (to: OrderStage, label: string) => {
    const ok = window.confirm(
      `¿Mover el pedido #${String(order.id).slice(0, 8).toUpperCase()} de «${reviewStatusLabel(order.status)}» a «${label}»?\n\n` +
      `${EXPLAIN[to]} Al cliente no se le envía ningún correo.`
    );
    if (!ok) return;
    setMoving(to);
    setMessage(null);
    try {
      onMoved(await moveOrderStage(order.id, to, order.status));
      setMessage({ ok: true, text: `Pedido movido a «${label}».` });
    } catch (e) {
      console.error('[Revisión] No se pudo mover el pedido', e);
      setMessage({
        ok: false,
        text: e instanceof OrderStageChangedError
          ? `No se movió: el pedido ahora está en «${reviewStatusLabel(e.status)}». Vuelve a la lista y ábrelo de nuevo.`
          : 'No se pudo mover el pedido. Revisa la conexión e inténtalo de nuevo.',
      });
    } finally {
      setMoving(null);
    }
  };

  return (
    <section aria-label="Etapa del pedido" className="max-w-6xl mx-auto px-4 py-4 border-b border-gray-100 space-y-3">
      {current ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-gray-700 mr-1">Etapa</span>
          {ORDER_STAGES.map(stage => (
            <button
              key={stage.id}
              onClick={() => move(stage.id, stage.label)}
              disabled={stage.id === current || moving !== null}
              aria-current={stage.id === current ? 'step' : undefined}
              title={stage.id === current ? 'Etapa actual' : `Mover a ${stage.label}`}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm font-bold rounded-lg border transition-colors ${
                stage.id === current
                  ? 'bg-indigo-700 border-indigo-700 text-white'
                  : 'bg-white border-gray-300 text-gray-700 hover:border-indigo-700 hover:text-indigo-700 disabled:opacity-50'
              }`}
            >
              {moving === stage.id && <Loader2 className="w-4 h-4 animate-spin" />}
              {stage.label}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-500">Este pedido aún no está pagado, así que no se puede mover de etapa desde aquí.</p>
      )}
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-700'}`}>{message.text}</p>
      )}
      {history.length > 0 && (
        <details className="text-sm text-gray-600">
          <summary className="cursor-pointer font-semibold">Cambios de etapa ({history.length})</summary>
          <ul className="mt-2 space-y-1">
            {[...history].reverse().map((h, i) => (
              <li key={i}>
                {formatDate(h.at)}: {reviewStatusLabel(h.from)} → {reviewStatusLabel(h.to)}
                {h.deliveredAt && ` (entregado antes el ${formatDate(toIsoDate(h.deliveredAt))})`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
};

export default StageMover;
