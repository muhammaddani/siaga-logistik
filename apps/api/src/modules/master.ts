import {
  Created,
  CreateItemInput,
  CreateLocationInput,
  CreateUserInput,
  IdParams,
  Item,
  Location,
  Ok,
  SetActiveInput,
  UpdatePopulationInput,
  UserAccount,
} from '@siaga/shared';
import { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow, assertLocation, currentUser, hashPassword } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, insertId, rows, transaction } from '../lib/db.ts';
import { invalid, notFound } from '../lib/errors.ts';
import type { App, Context } from './types.ts';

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
        `SELECT id, type, name, address, lat, lng, population, vulnerable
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
        `SELECT id, sku, name, unit, per_person_per_day::float8 AS "perPersonPerDay"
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
          `INSERT INTO items (sku, name, unit, per_person_per_day) VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [item.sku, item.name, item.unit, item.perPersonPerDay],
        );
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

  app.get(
    '/users',
    {
      schema: { tags: ['Data induk'], response: { 200: z.array(UserAccount) } },
      preHandler: allow(pool, 'ADMIN'),
    },
    () =>
      rows<UserAccount>(
        pool,
        `SELECT u.id, u.username, u.name, u.role, u.active, u.location_id AS "locationId",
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
          `INSERT INTO users (username, name, role, location_id, password_hash)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [account.username, account.name, account.role, account.locationId, hash],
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
        if (!active) await tx.query('DELETE FROM sessions WHERE user_id = $1', [id]);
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
