import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import pg from 'pg';

// Tanggal dikirim ke klien sebagai ISO 8601.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (value) => new Date(value).toISOString());

export type Pool = pg.Pool;
export type Tx = pg.PoolClient;
export type Queryable = Pool | Tx;

/** Zona waktu sesi dipasang di sini agar CURRENT_DATE mengikuti hari setempat. */
export const createPool = (connectionString: string, timezone: string): Pool =>
  new pg.Pool({
    connectionString,
    max: 10,
    statement_timeout: 15_000,
    options: `-c timezone=${timezone}`,
  });

/** Ubah kolom tanggal kedaluwarsa ke bentuk API: 'infinity' menjadi null. */
export const expiry = (column: string) =>
  `CASE WHEN ${column} = 'infinity' THEN NULL ELSE to_char(${column}, 'YYYY-MM-DD') END`;

export async function rows<T>(db: Queryable, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}

export async function first<T>(
  db: Queryable,
  sql: string,
  params: unknown[] = [],
): Promise<T | undefined> {
  return (await rows<T>(db, sql, params))[0];
}

export async function insertId(db: Queryable, sql: string, params: unknown[]): Promise<number> {
  const row = await first<{ id: number }>(db, sql, params);
  if (!row) throw new Error('INSERT tidak mengembalikan id');
  return row.id;
}

export async function transaction<T>(
  pool: Pool,
  work: (tx: Tx) => Promise<T>,
  begin = 'BEGIN',
): Promise<T> {
  const tx = await pool.connect();
  let broken: Error | undefined;
  try {
    await tx.query(begin);
    const result = await work(tx);
    await tx.query('COMMIT');
    return result;
  } catch (error) {
    await tx.query('ROLLBACK').catch((rollbackError: Error) => {
      broken = rollbackError;
    });
    throw error;
  } finally {
    tx.release(broken);
  }
}

/** Jalankan migrasi yang belum pernah dijalankan. Aman bila beberapa proses mulai bersamaan. */
export async function migrate(pool: Pool, directory: string): Promise<string[]> {
  const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
  return transaction(pool, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(727001)');
    await tx.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const done = new Set(
      (await rows<{ name: string }>(tx, 'SELECT name FROM schema_migrations')).map((r) => r.name),
    );
    const pending = files.filter((name) => !done.has(name));
    for (const name of pending) {
      await tx.query(await readFile(join(directory, name), 'utf8'));
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
    }
    return pending;
  });
}
