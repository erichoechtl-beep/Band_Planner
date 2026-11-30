import { copyFileSync, createReadStream, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Instanzen: Dieselbe App kann für eine bestimmte Band mit deren Daten ausgeliefert werden.
 * `vite build --mode <name>` legt instances/<name>/band-data.json neben die App, und jedes Gerät
 * lädt neue Stände von dort automatisch. Ohne Instanz (normaler Build) startet die App leer.
 */
function bandInstance(dataFile: string | null): Plugin {
  return {
    name: 'band-instance',
    configureServer(server) {
      if (!dataFile) return;
      server.middlewares.use((request, response, next) => {
        if (!request.url?.split('?')[0].endsWith('/band-data.json')) return next();
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.setHeader('Cache-Control', 'no-cache');
        createReadStream(dataFile).pipe(response);
      });
    },
    writeBundle(options) {
      const target = join(options.dir ?? 'dist', 'band-data.json');
      if (dataFile) copyFileSync(dataFile, target);
      // Die Produktversion liefert nie Band-Daten aus – auch nicht versehentlich aus public/.
      else if (existsSync(target)) rmSync(target);
    },
  };
}

/** Instanzen, die schon vor der Trennung im Einsatz waren, behalten ihren Speichernamen. */
const LEGACY_STORAGE_IDS: Record<string, string> = { brothr: 'band-planner' };

export default defineConfig(({ mode }) => {
  const instanceFile = join(process.cwd(), 'instances', mode, 'band-data.json');
  const dataFile = mode !== 'development' && mode !== 'production' && existsSync(instanceFile) ? instanceFile : null;
  if (mode !== 'development' && mode !== 'production' && !dataFile) throw new Error(`Instanz „${mode}“ nicht gefunden: ${instanceFile}`);
  // Eigener Gerätespeicher je Version, damit sich Versionen auf derselben Domain nicht die Daten teilen.
  // BROTHR behält den ursprünglichen Namen, sonst wären die Notizen auf den vorhandenen Geräten weg.
  const storageId = dataFile ? (LEGACY_STORAGE_IDS[mode] ?? `band-planner-${mode}`) : 'band-planner-app';

  return {
    // Relative Pfade: Die App läuft in jedem GitHub-Pages-Unterordner (z. B. /band-app/).
    base: './',
    define: {
      // Eigene Instanz: Band-Stand liegt neben der App. Produktversion: Quelle trägt die Band selbst ein.
      __DEFAULT_SYNC_URL__: JSON.stringify(dataFile ? './band-data.json' : ''),
      __STORAGE_ID__: JSON.stringify(storageId),
    },
    plugins: [
      react(),
      bandInstance(dataFile),
      VitePWA({
        registerType: 'autoUpdate',
        // Registrierung per Skript statt virtuellem Modul: Ein Update lädt die Seite
        // nie von selbst neu – also auch nicht mitten im Auftritt.
        injectRegister: 'script',
        includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
        manifest: {
          name: 'Band Planner',
          short_name: 'Band Planner',
          description: 'Songs, Leadsheets und Setlists für die ganze Band – auch offline.',
          lang: 'de',
          dir: 'ltr',
          start_url: './',
          scope: './',
          display: 'standalone',
          orientation: 'any',
          theme_color: '#0A0F1C',
          background_color: '#F4F6FA',
          categories: ['music', 'productivity'],
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Alle App-Assets inkl. PDF-Engine (.mjs) landen schon bei der Installation im Cache.
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,webp,woff2,pdf,wasm}'],
          // Die Band-Daten dürfen NIE aus dem Cache kommen, sonst sieht der GitHub-Sync veraltete Stände.
          globIgnores: ['band-data.json'],
          maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
          navigateFallback: 'index.html',
          // Neben einer Instanz liegt die Produktversion im Unterordner app/ mit eigenem Service Worker;
          // deren Seiten darf die Instanz nicht mit ihrer eigenen index.html beantworten.
          navigateFallbackDenylist: dataFile ? [new RegExp('/app(/|$)')] : [],
          clientsClaim: true,
          skipWaiting: true,
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.endsWith('/band-data.json'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url }) => url.pathname.toLowerCase().endsWith('.pdf'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'band-pdf-dokumente',
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: ({ request }) => request.destination === 'image',
              handler: 'CacheFirst',
              options: {
                cacheName: 'band-bilder',
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
      }),
    ],
    build: {
      // Die PDF-Engine ist groß, aber absichtlich Teil des Offline-Pakets.
      chunkSizeWarningLimit: 2000,
    },
  };
});
