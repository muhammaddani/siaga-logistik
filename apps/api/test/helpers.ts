import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createPool, first, migrate, type Pool } from '../src/lib/db.ts';
import { DEMO_PASSWORD, seedDemo } from '../src/seed.ts';

const TEST_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://siaga:siaga@localhost:5432/siaga_test';

/** `env`: pengaturan tambahan, misalnya alamat layanan peta tiruan. */
export async function startTestApp(env: Record<string, string> = {}) {
  // Pengaman: tes menghapus seluruh isi skema.
  if (!new URL(TEST_URL).pathname.endsWith('_test')) {
    throw new Error('Nama database tes harus berakhiran _test');
  }
  const config = loadConfig({
    DATABASE_URL: TEST_URL,
    LOG_LEVEL: 'silent',
    ...env,
  });
  const pool = createPool(config.databaseUrl, config.timezone);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await migrate(pool, config.migrationsDir);
  await seedDemo(pool);
  const app = await buildApp(config, pool);
  await app.ready();

  const login = async (username: string, password = DEMO_PASSWORD) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { username, password },
    });
    const cookie = response.cookies[0];
    if (!cookie) throw new Error(`Gagal masuk sebagai ${username}: ${response.body}`);
    const cookies = { [cookie.name]: cookie.value };
    return {
      get: (url: string) => app.inject({ method: 'GET', url: `/api${url}`, cookies }),
      post: (url: string, payload?: object, key: string = randomUUID()) =>
        app.inject({
          method: 'POST',
          url: `/api${url}`,
          cookies,
          headers: { 'idempotency-key': key },
          ...(payload ? { payload } : {}),
        }),
      /** Kirim berkas mentah, misalnya foto bukti. */
      upload: (url: string, file: Buffer, type: string, key: string = randomUUID()) =>
        app.inject({
          method: 'POST',
          url: `/api${url}`,
          cookies,
          headers: { 'idempotency-key': key, 'content-type': type },
          payload: file,
        }),
    };
  };

  return {
    app,
    pool,
    login,
    close: async () => {
      await app.close();
      await pool.end();
    },
  };
}
export type TestApp = Awaited<ReturnType<typeof startTestApp>>;
export type Client = Awaited<ReturnType<TestApp['login']>>;

export async function idOf(pool: Pool, table: 'items' | 'locations' | 'users', name: string) {
  const row = await first<{ id: number }>(pool, `SELECT id FROM ${table} WHERE name = $1`, [name]);
  if (!row) throw new Error(`${name} tidak ada di ${table}`);
  return row.id;
}

export async function balance(pool: Pool, locationId: number, itemId: number) {
  return (
    (await first<{ onHand: number; reserved: number }>(
      pool,
      `SELECT sum(on_hand)::int AS "onHand", sum(reserved)::int AS reserved FROM stock_balances
       WHERE location_id = $1 AND item_id = $2 HAVING count(*) > 0`,
      [locationId, itemId],
    )) ?? { onHand: 0, reserved: 0 }
  );
}
