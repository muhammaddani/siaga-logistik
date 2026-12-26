import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const databaseUrl =
  process.env.E2E_DATABASE_URL ?? 'postgres://siaga:siaga@localhost:5432/siaga_e2e';
const origin = 'http://localhost:3100';

// Menguji hasil build produksi, termasuk service worker. Database harus kosong sebelum mulai.
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: origin, locale: 'id-ID', trace: 'retain-on-failure', actionTimeout: 8_000 },
  // Chromium lengkap dengan mode tanpa layar yang baru, bukan headless shell yang ringan: hanya ini
  // yang menyediakan notifikasi dan push seperti Chrome di HP petugas.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: 'chromium' } }],
  webServer: {
    command: 'node apps/api/dist/cli.js seed-demo && node apps/api/dist/main.js',
    url: `${origin}/readyz`,
    env: {
      DATABASE_URL: databaseUrl,
      PORT: '3100',
      APP_ORIGIN: origin,
      WEB_DIR: fileURLToPath(new URL('./apps/web/dist', import.meta.url)),
      LOG_LEVEL: 'warn',
      // Notifikasi tetap diantrekan, tetapi tidak dikirim ke layanan push sungguhan.
      PUSH_DELIVERY: 'off',
    },
  },
});
