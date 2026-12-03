import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  lookupUploaded,
  recordUploaded,
  registerPhotoSignature,
  signatureForUrl,
  getReservedOrderId,
  setReservedOrderId,
  clearReservedOrderId,
  purgeExpiredUploads,
  __resetUploadLedgerMemory,
} from './uploadLedger';

// En Node no hay IndexedDB: aquí se prueba la parte en memoria y que la parte
// persistente se degrade sin romper nada. La persistencia real se comprobó en
// el navegador.

describe('uploadLedger', () => {
  beforeEach(() => __resetUploadLedgerMemory());

  it('reutiliza en la misma carpeta lo subido en un intento anterior', async () => {
    recordUploaded('orders/u1/o1', 'blob:http://x/a', 'https://storage/a');
    expect(await lookupUploaded('orders/u1/o1', 'blob:http://x/a')).toBe('https://storage/a');
  });

  it('nunca reutiliza un archivo de la carpeta de otro pedido', async () => {
    recordUploaded('orders/u1/o1', 'blob:http://x/a', 'https://storage/a');
    expect(await lookupUploaded('orders/u1/o2', 'blob:http://x/a')).toBeNull();
  });

  it('lo de esta sesión no se vuelve a comprobar contra Storage', async () => {
    const verify = vi.fn(async () => false);
    recordUploaded('orders/u1/o1', 'blob:http://x/a', 'https://storage/a');
    expect(await lookupUploaded('orders/u1/o1', 'blob:http://x/a', { verify })).toBe('https://storage/a');
    expect(verify).not.toHaveBeenCalled();
  });

  it('sin IndexedDB, una foto desconocida (o con firma) simplemente no está', async () => {
    registerPhotoSignature('blob:http://x/new', 'a.jpg|10|1');
    expect(signatureForUrl('blob:http://x/new')).toBe('a.jpg|10|1');
    expect(await lookupUploaded('orders/u1/o1', 'blob:http://x/new')).toBeNull();
    expect(await purgeExpiredUploads()).toBe(false);
  });

  it('ignora firmas vacías', () => {
    registerPhotoSignature('blob:http://x/a', '');
    registerPhotoSignature('', 'a|1|1');
    expect(signatureForUrl('blob:http://x/a')).toBeUndefined();
  });

  describe('id de pedido reservado', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('se guarda por usuario y se borra cuando el pedido ya existe', () => {
      const store = new Map<string, string>();
      vi.stubGlobal('localStorage', {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      });
      expect(getReservedOrderId('u1')).toBeNull();
      setReservedOrderId('u1', 'r-1');
      expect(getReservedOrderId('u1')).toBe('r-1');
      expect(getReservedOrderId('u2')).toBeNull();
      clearReservedOrderId('u1');
      expect(getReservedOrderId('u1')).toBeNull();
    });

    it('sin localStorage no lanza', () => {
      vi.stubGlobal('localStorage', {
        getItem: () => { throw new Error('denied'); },
        setItem: () => { throw new Error('denied'); },
        removeItem: () => { throw new Error('denied'); },
      });
      expect(getReservedOrderId('u1')).toBeNull();
      expect(() => setReservedOrderId('u1', 'r')).not.toThrow();
      expect(() => clearReservedOrderId('u1')).not.toThrow();
    });
  });
});
