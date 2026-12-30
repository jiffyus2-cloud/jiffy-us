import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Ayudas que comparten la página y los trozos bajo demanda (HEIC, festivos, jspdf).
// Si viven en el archivo principal, cada trozo lo importa y cambia de nombre en
// cada despliegue aunque su código sea el mismo; aparte, conserva el nombre y una
// pestaña abierta antes del despliegue lo sigue encontrando.
const SHARED_HELPERS = /commonjsHelpers|commonjs-dynamic-modules|vite\/preload-helper|@babel\/runtime/

export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) => (SHARED_HELPERS.test(id) ? 'helpers' : undefined),
      },
    },
  },
  plugins: [
    // The React and Tailwind plugins are both required for Make, even if
    // Tailwind is not being actively used – do not remove them
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon-180x180.png', 'pwa-192x192.png', 'pwa-512x512.png'],
      manifest: {
        name: 'Jiffy Photos',
        short_name: 'Jiffy',
        description: 'Crea álbumes de fotos, calendarios y regalos personalizados con Jiffy Photos.',
        theme_color: '#ffffff',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Aparta el código de la versión anterior antes de que se borre su precache.
        importScripts: ['/sw-trozos-anteriores.js'],
        globIgnores: ['**/node_modules/**/*', 'sw-trozos-anteriores.js'],
        runtimeCaching: [
          {
            // Solo llegan aquí los trozos que no son de la versión actual: los
            // actuales los responde antes el precache. Se copia tal cual a sw.js,
            // así que no puede usar nada de este archivo.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/.*\.js$/.test(url.pathname),
            handler: ({ request }) => (self as any).jiffyPreviousChunk(request),
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
})
