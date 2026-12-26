import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createPool, migrate } from './lib/db.ts';
import { startPushWorker } from './lib/push.ts';

const config = loadConfig();
const pool = createPool(config.databaseUrl, config.timezone);
const app = await buildApp(config, pool);
pool.on('error', (error) => app.log.error(error, 'Koneksi database terputus'));

const applied = await migrate(pool, config.migrationsDir);
if (applied.length > 0) app.log.info({ applied }, 'Migrasi dijalankan');

const cleanup = () =>
  pool
    .query(
      `WITH old_keys AS (DELETE FROM idempotency_keys WHERE created_at < now() - interval '30 days')
       DELETE FROM sessions WHERE expires_at < now()`,
    )
    .catch((error) => app.log.error(error, 'Pembersihan data lama gagal'));
await cleanup();
const timer = setInterval(cleanup, 6 * 3_600_000);
const stopPush = await startPushWorker(pool, config, app.log);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    clearInterval(timer);
    await stopPush();
    await app.close();
    await pool.end();
  });
}

await app.listen({ host: config.host, port: config.port });
