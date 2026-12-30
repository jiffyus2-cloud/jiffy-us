import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * public/sw-trozos-anteriores.js corre dentro del service worker, así que aquí se
 * evalúa tal cual con una Cache API mínima en memoria.
 */
const SOURCE = readFileSync(join(__dirname, '../../../public/sw-trozos-anteriores.js'), 'utf8');
const ORIGIN = 'https://jiffy.test';
const PRECACHE = `workbox-precache-v2-${ORIGIN}/`;
const KEPT = 'jiffy-trozos-anteriores';
const DAY = 24 * 60 * 60 * 1000;

class FakeCache {
  entries = new Map<string, Response>();
  private url = (r: string | { url: string }) => (typeof r === 'string' ? r : r.url);
  async keys() { return [...this.entries.keys()].map(url => ({ url })); }
  async match(r: string | { url: string }) { return this.entries.get(this.url(r))?.clone(); }
  async put(r: string | { url: string }, response: Response) { this.entries.set(this.url(r), response); }
  async delete(r: string | { url: string }) { return this.entries.delete(this.url(r)); }
}

let stores: Map<string, FakeCache>;
let self: any;
let install: () => Promise<unknown>;
let fetchMock: ReturnType<typeof vi.fn>;

const open = (name: string) => {
  if (!stores.has(name)) stores.set(name, new FakeCache());
  return stores.get(name)!;
};
const add = (path: string, body: string, type = 'application/javascript', revision = '') =>
  open(PRECACHE).put(`${ORIGIN}${path}${revision}`, new Response(body, { headers: { 'content-type': type } }));
const keptPaths = () => [...open(KEPT).entries.keys()].map(u => new URL(u).pathname).sort();

beforeEach(() => {
  stores = new Map();
  fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
  self = {
    addEventListener: (type: string, listener: (e: any) => void) => {
      expect(type).toBe('install');
      install = () => new Promise(resolve => listener({ waitUntil: resolve }));
    },
  };
  const caches = { open: async (n: string) => open(n), keys: async () => [...stores.keys()] };
  new Function('self', 'caches', 'fetch', SOURCE)(self, caches, fetchMock);
});

describe('código de la versión anterior (service worker)', () => {
  it('aparta los trozos bajo demanda antes de que se borre su precache, y los sirve', async () => {
    await add('/index.html', '<script src="/assets/index-A.js"></script>', 'text/html', '?__WB_REVISION__=1');
    await add('/assets/index-A.js', 'principal');
    await add('/assets/wasm-bundle-A.js', 'conversor');
    await add('/assets/index-A.css', 'estilos', 'text/css');
    await add('/registerSW.js', 'registro');

    await install();
    stores.delete(PRECACHE); // lo que hace la versión nueva al activarse

    expect(keptPaths()).toEqual(['/assets/wasm-bundle-A.js']);
    const response = await self.jiffyPreviousChunk({ url: `${ORIGIN}/assets/wasm-bundle-A.js` });
    expect(await response.text()).toBe('conversor');
    expect(response.headers.get('content-type')).toContain('javascript');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lo que no está apartado se pide a la red', async () => {
    const response = await self.jiffyPreviousChunk({ url: `${ORIGIN}/assets/otro.js` });
    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('no aparta una página HTML guardada con nombre de código', async () => {
    await add('/assets/wasm-bundle-A.js', '<!doctype html>', 'text/html');
    await install();
    expect(keptPaths()).toEqual([]);
  });

  it('conserva varias versiones y borra las de más de 7 días', async () => {
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(100 * DAY);
      await add('/assets/wasm-bundle-A.js', 'A');
      await install();
      stores.delete(PRECACHE);

      now.mockReturnValue(105 * DAY);
      await add('/assets/wasm-bundle-B.js', 'B');
      await install();
      stores.delete(PRECACHE);
      expect(keptPaths()).toEqual(['/assets/wasm-bundle-A.js', '/assets/wasm-bundle-B.js']);

      now.mockReturnValue(108 * DAY);
      await install();
      expect(keptPaths()).toEqual(['/assets/wasm-bundle-B.js']);
    } finally {
      now.mockRestore();
    }
  });

  it('si no hay espacio, la versión nueva se instala igual', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await add('/assets/wasm-bundle-A.js', 'A');
    open(KEPT).put = async () => { throw new Error('QuotaExceededError'); };
    await expect(install()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
