/** Lista y búsqueda del modo de revisión. */
const STATUS_LABELS: Record<string, string> = {
  draft: 'Borrador',
  saved_draft: 'Borrador guardado',
  pending_payment: 'Pendiente de pago',
  paid: 'Pagado',
  mock_paid: 'Pagado (prueba)',
  en_produccion: 'En producción',
  enviado: 'Enviado',
  entregado: 'Entregado',
};

export const reviewStatusLabel = (status: unknown): string =>
  STATUS_LABELS[String(status)] || String(status || 'Sin estado');

/** Las fechas viejas son Timestamp de Firestore; las nuevas, texto ISO. */
export const toIsoDate = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && typeof value.seconds === 'number') return new Date(value.seconds * 1000).toISOString();
  return String(value);
};

export const reviewCustomer = (order: any): string =>
  order.shippingAddress?.name || order.customerName || order.shippingAddress?.email || order.customerEmail || 'Sin nombre';

export const reviewTitle = (order: any): string =>
  order.coverData?.title || order.customization?.coverContent?.coverTitle || order.product?.name || 'Sin título';

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** El álbum personalizado se gestiona por WhatsApp: no tiene diseño que abrir. */
export const isReviewable = (order: any): boolean => order.productType !== 'custom-album';

export function filterReviewOrders<T extends Record<string, any>>(orders: T[], search: string, status: string): T[] {
  const words = fold(search).replace(/#/g, '').split(/\s+/).filter(Boolean);
  return orders.filter(order => {
    if (!isReviewable(order)) return false;
    if (status !== 'all' && order.status !== status) return false;
    if (words.length === 0) return true;
    const text = fold([
      order.id,
      order.customerName, order.customerEmail,
      order.shippingAddress?.name, order.shippingAddress?.email, order.shippingAddress?.phone,
      reviewTitle(order),
    ].filter(Boolean).join(' '));
    return words.every(w => text.includes(w));
  });
}
