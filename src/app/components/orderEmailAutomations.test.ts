import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/firebase', () => ({ auth: {}, db: {}, storage: {} }));

import { withSavedTemplate } from './OrderEmailAutomationsSection';
import { ORDER_EMAIL_EVENTS, type OrderEmailEvent, type OrderEmailTemplate } from '../../services/massEmailApi';

const base = () => Object.fromEntries(
  ORDER_EMAIL_EVENTS.map(e => [e, { enabled: false, subject: e, body: e, format: 'text', customized: false }]),
) as Record<OrderEmailEvent, OrderEmailTemplate>;

describe('withSavedTemplate', () => {
  it('«Listo para recoger» sin guardar se enciende junto con «En camino», conservando su texto', () => {
    const next = withSavedTemplate(base(), 'enviado', { ...base().enviado, enabled: true, customized: true });
    expect(next.enviado.enabled).toBe(true);
    expect(next.listo_recoger).toMatchObject({ enabled: true, subject: 'listo_recoger' });
    expect(next.entregado.enabled).toBe(false);
  });

  it('una vez guardado va por su cuenta', () => {
    const prev = withSavedTemplate(base(), 'listo_recoger', { ...base().listo_recoger, customized: true });
    expect(withSavedTemplate(prev, 'enviado', { ...prev.enviado, enabled: true }).listo_recoger.enabled).toBe(false);
  });
});
