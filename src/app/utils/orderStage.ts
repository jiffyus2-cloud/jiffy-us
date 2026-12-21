/**
 * Cambio manual de etapa desde el modo de revisión (garantías): a diferencia del
 * tablero, un pedido enviado o entregado puede volver atrás.
 */
export type OrderStage = 'pagado' | 'en_produccion' | 'enviado' | 'entregado';

export const ORDER_STAGES: { id: OrderStage; label: string }[] = [
  { id: 'pagado', label: 'Pagado' },
  { id: 'en_produccion', label: 'En producción' },
  { id: 'enviado', label: 'Enviado' },
  { id: 'entregado', label: 'Entregado' },
];

export interface StageChange {
  from: string;
  to: string;
  at: string;
  /** Fecha de entrega que tenía al moverlo: volver a entregarlo la reemplaza. */
  deliveredAt?: string;
}

const PAID = ['paid', 'mock_paid'];

/** `null` si aún no se ha pagado: esos pedidos no se mueven a mano. */
export function orderStage(status: unknown): OrderStage | null {
  const value = String(status);
  if (PAID.includes(value)) return 'pagado';
  return ORDER_STAGES.some(s => s.id === value) ? (value as OrderStage) : null;
}

/** Campos que cambian en el pedido, o `null` si ese movimiento no se permite. */
export function stageChange(order: any, to: OrderStage, now: string): { fields: Record<string, any>; entry: StageChange } | null {
  const from = orderStage(order.status);
  if (!from || from === to) return null;
  // Los entregados antiguos no tienen `deliveredAt`: vale su última actualización,
  // que este movimiento va a reemplazar.
  const deliveredAt = order.deliveredAt || (from === 'entregado' ? order.updatedAt : null);
  // «Pagado» recupera si el pedido era real o cerrado sin cobro (mock_paid).
  const status = to === 'pagado' ? (PAID.includes(order.paidStatus) ? order.paidStatus : 'paid') : to;
  return {
    fields: {
      status,
      updatedAt: now,
      ...(to === 'entregado' ? { deliveredAt: now } : {}),
      ...(from === 'pagado' ? { paidStatus: order.status } : {}),
    },
    entry: {
      from: order.status,
      to: status,
      at: now,
      ...(deliveredAt ? { deliveredAt } : {}),
    },
  };
}
