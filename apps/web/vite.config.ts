import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  // Data tersimpan dari versi lama dibuang bila bentuknya mungkin berubah.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Siaga Logistik',
        short_name: 'Siaga',
        description: 'Penyaluran bantuan bencana dari gudang sampai posko',
        lang: 'id',
        display: 'standalone',
        start_url: '/',
        theme_color: '#123c36',
        background_color: '#f4f6f3',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        ],
      },
      workbox: {
        // Hanya kerangka aplikasi. Data API disimpan TanStack Query agar bisa dihapus saat keluar.
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        // Penangan notifikasi ke HP.
        importScripts: ['push-sw.js'],
        navigateFallbackDenylist: [/^\/api\//, /^\/(healthz|readyz)$/],
        // Pembaca kode batang untuk browser tanpa BarcodeDetector (sekitar 1 MB). Tidak ikut
        // diunduh saat memasang aplikasi agar hemat kuota; disimpan saat pertama kali dipakai.
        runtimeCaching: [
          {
            urlPattern: /\/assets\/.*\.wasm$/,
            handler: 'CacheFirst',
            options: { cacheName: 'pembaca-kode-batang', expiration: { maxEntries: 2 } },
          },
        ],
      },
    }),
  ],
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
});
