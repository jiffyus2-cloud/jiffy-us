// Código de versiones anteriores para pestañas ya abiertas.
//
// Al desplegar, el service worker nuevo entra en cuanto se instala y borra el
// precache anterior. La página abierta sigue en la versión vieja y sus trozos
// bajo demanda (conversor HEIC, festivos) ya no están ni aquí ni en el servidor.
// Antes de ese borrado se apartan en otra caché; de ahí los sirve la regla
// `runtimeCaching` de vite.config.ts.
//
// Lo carga el sw.js generado (workbox.importScripts). Vive en public/, sin compilar.
(() => {
  // Sin «-precache-» en el nombre: cleanupOutdatedCaches borraría la caché.
  const CACHE = 'jiffy-trozos-anteriores';
  const SAVED_AT = 'x-jiffy-apartado';
  const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

  const isJs = response => /javascript/.test(response.headers.get('content-type') || '');

  async function keepPreviousChunks(now = Date.now()) {
    const kept = await caches.open(CACHE);
    for (const request of await kept.keys()) {
      const response = await kept.match(request);
      if (!response || now - Number(response.headers.get(SAVED_AT)) > KEEP_MS) await kept.delete(request);
    }

    for (const name of await caches.keys()) {
      if (!name.includes('-precache-')) continue;
      const precache = await caches.open(name);
      const requests = await precache.keys();
      const page = requests.find(r => new URL(r.url).pathname === '/index.html');
      const html = page ? await (await precache.match(page)).text() : '';
      for (const request of requests) {
        const { pathname } = new URL(request.url);
        if (!/^\/assets\/.*\.js$/.test(pathname)) continue;
        // Lo que carga index.html ya está en memoria en la pestaña abierta, y es lo más pesado.
        if (html.includes(pathname)) continue;
        const response = await precache.match(request);
        if (!response || !isJs(response)) continue;
        const headers = new Headers(response.headers);
        headers.set(SAVED_AT, String(now));
        await kept.put(request.url, new Response(await response.blob(), { headers }));
      }
    }
  }

  /** Un trozo que no es de la versión actual: primero lo apartado, luego la red. */
  self.jiffyPreviousChunk = async request => {
    const kept = await caches.open(CACHE);
    return (await kept.match(request.url, { ignoreVary: true })) || fetch(request);
  };

  // En `install` el precache anterior sigue entero: se borra en `activate`.
  // Si falla (p. ej. sin espacio), la versión nueva se instala igual.
  self.addEventListener('install', event => {
    event.waitUntil(keepPreviousChunks().catch(error => {
      console.warn('[SW] No se pudo apartar el código de la versión anterior:', error);
    }));
  });
})();
