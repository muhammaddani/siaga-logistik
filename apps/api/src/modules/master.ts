import {
  Created,
  CreateItemInput,
  CreateLocationInput,
  CreateUserInput,
  IdParams,
  Item,
  Location,
  Ok,
  ResetPasswordInput,
  SetActiveInput,
  UpdateLocationInput,
  UpdatePopulationInput,
  UserAccount,
} from '@siaga/shared';
import { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow, assertLocation, currentUser, hashPassword } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, insertId, rows, type Tx, transaction } from '../lib/db.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import type { App, Context } from './types.ts';

/** Ganti seluruh kode batang satu barang. Kode milik barang lain ditolak dengan nama barangnya. */
async function saveBarcodes(tx: Tx, itemId: number, codes: string[]) {
  const taken = await first<{ code: string; name: string }>(
    tx,
    `SELECT b.code, i.name FROM item_barcodes b JOIN items i ON i.id = b.item_id
     WHERE b.code = ANY($1) AND b.item_id <> $2 LIMIT 1`,
    [codes, itemId],
  );
  if (taken) throw conflict(`Kode batang ${taken.code} sudah dipakai untuk ${taken.name}`);
  await tx.query('DELETE FROM item_barcodes WHERE item_id = $1 AND NOT (code = ANY($2))', [
    itemId,
    codes,
  ]);
  // Kode yang direbut transaksi lain di saat yang sama tetap ditolak oleh kunci utama.
  await tx.query(
    `INSERT INTO item_barcodes (code, item_id)
     SELECT c, $2 FROM unnest($1::text[]) c
     WHERE NOT EXISTS (SELECT 1 FROM item_barcodes WHERE code = c AND item_id = $2)`,
    [codes, itemId],
  );
}

export function masterRoutes(app: App, { pool }: Context) {
  app.get(
    '/locations',
    {
      schema: { tags: ['Data induk'], response: { 200: z.array(Location) } },
      preHandler: allow(pool),
    },
    () =>
      rows<Location>(
        pool,
        `SELECT id, type, name, address, lat, lng, population, vulnerable, active
         FROM locations ORDER BY type, name`,
      ),
  );

  app.post(
    '/locations',
    {
      schema: { tags: ['Data induk'], body: CreateLocationInput, response: { 201: Created } },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    async (request, reply) => {
      const l = request.body;
      const result = await runCommand(pool, request, async (tx, user) => {
        const id = await insertId(
          tx,
          `INSERT INTO locations (type, name, address, lat, lng, population, vulnerable)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [l.type, l.name, l.address, l.lat, l.lng, l.population, l.vulnerable],
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'TAMBAH_LOKASI',
          entity: 'lokasi',
          entityId: id,
          detail: l,
        });
        return { id };
      });
      return reply.code(201).send(result);
    },
  );

  app.post(
    '/locations/:id',
    {
      schema: {
        tags: ['Data induk'],
        summary: 'Ubah atau tutup lokasi',
        params: IdParams,
        body: UpdateLocationInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { id } = request.params;
        const after = request.body;
        const before = await first<{ active: boolean }>(
          tx,
          'SELECT name, address, lat, lng, active FROM locations WHERE id = $1 FOR UPDATE',
          [id],
        );
        if (!before) throw notFound('Lokasi');
        if (before.active && !after.active) {
          const busy = await first<{ stock: boolean; shipments: boolean; requests: boolean }>(
            tx,
            `SELECT EXISTS (SELECT 1 FROM stock_balances WHERE location_id = $1 AND on_hand > 0)
                      AS stock,
                    EXISTS (SELECT 1 FROM shipments WHERE $1 IN (warehouse_id, posko_id)
                              AND status IN ('DISIAPKAN', 'DI_JALAN')) AS shipments,
                    EXISTS (SELECT 1 FROM requests WHERE posko_id = $1 AND status = 'TERBUKA')
                      AS requests`,
            [id],
          );
          if (busy?.shipments) throw conflict('Masih ada pengiriman berjalan di lokasi ini');
          if (busy?.requests) throw conflict('Masih ada permintaan terbuka dari lokasi ini');
          if (busy?.stock) throw conflict('Masih ada stok tercatat di lokasi ini');
        }
        await tx.query(
          `UPDATE locations SET name = $2, address = $3, lat = $4, lng = $5, active = $6
           WHERE id = $1`,
          [id, after.name, after.address, after.lat, after.lng, after.active],
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: before.active && !after.active ? 'TUTUP_LOKASI' : 'UBAH_LOKASI',
          entity: 'lokasi',
          entityId: id,
          detail: { before, after },
        });
        return { ok: true as const };
      }),
  );

  app.post(
    '/locations/:id/population',
    {
      schema: {
        tags: ['Data induk'],
        params: IdParams,
        body: UpdatePopulationInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'POSKO'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { id } = request.params;
        const { population, vulnerable } = request.body;
        assertLocation(user, id);
        const before = await first<{ population: number; vulnerable: number }>(
          tx,
          `SELECT population, vulnerable FROM locations WHERE id = $1 AND type = 'POSKO' FOR UPDATE`,
          [id],
        );
        if (!before) throw notFound('Posko');
        await tx.query('UPDATE locations SET population = $2, vulnerable = $3 WHERE id = $1', [
          id,
          population,
          vulnerable,
        ]);
        await appendAudit(tx, {
          actorId: user.id,
          action: 'UBAH_JUMLAH_PENGUNGSI',
          entity: 'lokasi',
          entityId: id,
          detail: { before, after: { population, vulnerable } },
        });
        return { ok: true as const };
      }),
  );

  app.get(
    '/items',
    { schema: { tags: ['Data induk'], response: { 200: z.array(Item) } }, preHandler: allow(pool) },
    () =>
      rows<Item>(
        pool,
        `SELECT id, sku, name, unit, per_person_per_day::float8 AS "perPersonPerDay",
                tracks_expiry AS "tracksExpiry",
                coalesce((SELECT array_agg(code ORDER BY code) FROM item_barcodes b
                          WHERE b.item_id = items.id), '{}') AS barcodes
         FROM items ORDER BY name`,
      ),
  );

  app.post(
    '/items',
    {
      schema: { tags: ['Data induk'], body: CreateItemInput, response: { 201: Created } },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    async (request, reply) => {
      const item = request.body;
      const result = await runCommand(pool, request, async (tx, user) => {
        const id = await insertId(
          tx,
          `INSERT INTO items (sku, name, unit, per_person_per_day, tracks_expiry)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [item.sku, item.name, item.unit, item.perPersonPerDay, item.tracksExpiry],
        );
        await saveBarcodes(tx, id, item.barcodes);
        await appendAudit(tx, {
          actorId: user.id,
          action: 'TAMBAH_BARANG',
          entity: 'barang',
          entityId: id,
          detail: item,
        });
        return { id };
      });
      return reply.code(201).send(result);
    },
  );

  app.post(
    '/items/:id',
    {
      schema: {
        tags: ['Data induk'],
        summary: 'Ubah barang',
        params: IdParams,
        body: CreateItemInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { id } = request.params;
        const after = request.body;
        const before = await first<{ unit: string; tracksExpiry: boolean }>(
          tx,
          `SELECT sku, name, unit, per_person_per_day::float8 AS "perPersonPerDay",
                  tracks_expiry AS "tracksExpiry",
                  coalesce((SELECT array_agg(code ORDER BY code) FROM item_barcodes
                            WHERE item_id = $1), '{}') AS barcodes
           FROM items WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!before) throw notFound('Barang');
        // Mengganti satuan akan mengubah arti semua angka yang sudah tercatat.
        if (before.unit !== after.unit || before.tracksExpiry !== after.tracksExpiry) {
          const used = await first(
            tx,
            `SELECT 1 WHERE EXISTS (SELECT 1 FROM stock_movements WHERE item_id = $1)
                         OR EXISTS (SELECT 1 FROM request_lines WHERE item_id = $1)`,
            [id],
          );
          if (used) {
            throw conflict('Satuan dan pencatatan kedaluwarsa tidak bisa diubah setelah dipakai');
          }
        }
        await tx.query(
          `UPDATE items SET sku = $2, name = $3, unit = $4, per_person_per_day = $5,
                  tracks_expiry = $6 WHERE id = $1`,
          [id, after.sku, after.name, after.unit, after.perPersonPerDay, after.tracksExpiry],
        );
        await saveBarcodes(tx, id, after.barcodes);
        await appendAudit(tx, {
          actorId: user.id,
          action: 'UBAH_BARANG',
          entity: 'barang',
          entityId: id,
          detail: { before, after },
        });
        return { ok: true as const };
      }),
  );

  app.get(
    '/users',
    {
      schema: { tags: ['Data induk'], response: { 200: z.array(UserAccount) } },
      preHandler: allow(pool, 'ADMIN'),
    },
    () =>
      rows<UserAccount>(
        pool,
        `SELECT u.id, u.username, u.name, u.role, u.active, u.phone,
                u.must_change_password AS "mustChangePassword", u.location_id AS "locationId",
                l.name AS "locationName"
         FROM users u LEFT JOIN locations l ON l.id = u.location_id ORDER BY u.username`,
      ),
  );

  app.post(
    '/users',
    {
      schema: { tags: ['Data induk'], body: CreateUserInput, response: { 201: Created } },
      preHandler: allow(pool, 'ADMIN'),
    },
    async (request, reply) => {
      const { password, ...account } = request.body;
      const user = currentUser(request);
      const hash = await hashPassword(password);
      // Tanpa runCommand: sidik jari permintaan ikut menyimpan jejak kata sandi dengan hash cepat.
      // Nama pengguna yang unik sudah mencegah akun ganda.
      const result = await transaction(pool, async (tx) => {
        if (account.locationId !== null) {
          const location = await first<{ type: string }>(
            tx,
            'SELECT type FROM locations WHERE id = $1',
            [account.locationId],
          );
          if (location?.type !== account.role) throw invalid('Jenis lokasi tidak sesuai peran');
        }
        const id = await insertId(
          tx,
          `INSERT INTO users (username, name, role, location_id, password_hash, must_change_password, phone)
           VALUES ($1, $2, $3, $4, $5, true, $6) RETURNING id`,
          [account.username, account.name, account.role, account.locationId, hash, account.phone],
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'TAMBAH_PENGGUNA',
          entity: 'pengguna',
          entityId: id,
          detail: account,
        });
        return { id };
      });
      return reply.code(201).send(result);
    },
  );

  app.post(
    '/users/:id/password',
    {
      schema: {
        tags: ['Data induk'],
        summary: 'Buatkan kata sandi baru dan keluarkan semua perangkat pengguna',
        params: IdParams,
        body: ResetPasswordInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN'),
    },
    async (request) => {
      const user = currentUser(request);
      const { id } = request.params;
      if (id === user.id) throw invalid('Ganti kata sandi sendiri lewat halaman Akun');
      const hash = await hashPassword(request.body.password);
      await transaction(pool, async (tx) => {
        const updated = await tx.query(
          'UPDATE users SET password_hash = $2, must_change_password = true WHERE id = $1',
          [id, hash],
        );
        if (updated.rowCount === 0) throw notFound('Pengguna');
        await tx.query('DELETE FROM sessions WHERE user_id = $1', [id]);
        // HP yang mungkin hilang tidak boleh terus menerima kabar.
        await tx.query('DELETE FROM push_subscriptions WHERE user_id = $1', [id]);
        await appendAudit(tx, {
          actorId: user.id,
          action: 'RESET_KATA_SANDI',
          entity: 'pengguna',
          entityId: id,
          detail: {},
        });
      });
      return { ok: true as const };
    },
  );

  app.post(
    '/users/:id/active',
    {
      schema: {
        tags: ['Data induk'],
        params: IdParams,
        body: SetActiveInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { id } = request.params;
        const { active } = request.body;
        if (id === user.id) throw invalid('Anda tidak bisa menonaktifkan akun sendiri');
        const updated = await tx.query('UPDATE users SET active = $2 WHERE id = $1', [id, active]);
        if (updated.rowCount === 0) throw notFound('Pengguna');
        if (!active) {
          await tx.query('DELETE FROM sessions WHERE user_id = $1', [id]);
          await tx.query('DELETE FROM push_subscriptions WHERE user_id = $1', [id]);
        }
        await appendAudit(tx, {
          actorId: user.id,
          action: active ? 'AKTIFKAN_PENGGUNA' : 'NONAKTIFKAN_PENGGUNA',
          entity: 'pengguna',
          entityId: id,
          detail: {},
        });
        return { ok: true as const };
      }),
  );
}
