import { Ok, RouteCondition, RouteKey, SetRouteInput } from '@siaga/shared';
import { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, rows } from '../lib/db.ts';
import { invalid, notFound } from '../lib/errors.ts';
import type { App, Context } from './types.ts';

/** Kondisi jalan gudang → posko yang dipakai usulan alokasi. */
export function routeRoutes(app: App, { pool }: Context) {
  const preHandler = allow(pool, 'ADMIN', 'KOORDINATOR');

  app.get(
    '/routes',
    { schema: { tags: ['Alokasi'], response: { 200: z.array(RouteCondition) } }, preHandler },
    () =>
      rows<RouteCondition>(
        pool,
        `SELECT r.warehouse_id AS "warehouseId", r.posko_id AS "poskoId", r.blocked,
                r.road_km::float8 AS "roadKm", r.note, u.name AS "updatedByName",
                r.updated_at AS "updatedAt"
         FROM route_conditions r JOIN users u ON u.id = r.updated_by
         ORDER BY r.blocked DESC, r.updated_at DESC`,
      ),
  );

  app.post(
    '/routes',
    {
      schema: {
        tags: ['Alokasi'],
        summary: 'Tandai jalan putus atau catat jarak tempuh nyata',
        body: SetRouteInput,
        response: { 200: Ok },
      },
      preHandler,
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const route = request.body;
        const ends = await rows<{ id: number; type: string }>(
          tx,
          'SELECT id, type FROM locations WHERE id = ANY($1)',
          [[route.warehouseId, route.poskoId]],
        );
        const typeOf = (id: number) => ends.find((l) => l.id === id)?.type;
        if (typeOf(route.warehouseId) !== 'GUDANG' || typeOf(route.poskoId) !== 'POSKO') {
          throw invalid('Rute harus dari gudang ke posko');
        }
        // Jarak tempuh tidak berarti apa-apa untuk jalan yang putus.
        const roadKm = route.blocked ? null : route.roadKm;
        await tx.query(
          `INSERT INTO route_conditions (warehouse_id, posko_id, blocked, road_km, note, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (warehouse_id, posko_id) DO UPDATE
           SET blocked = $3, road_km = $4, note = $5, updated_by = $6, updated_at = now()`,
          [route.warehouseId, route.poskoId, route.blocked, roadKm, route.note, user.id],
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'TANDAI_RUTE',
          entity: 'rute',
          entityId: `${route.warehouseId}-${route.poskoId}`,
          detail: { ...route, roadKm },
        });
        return { ok: true as const };
      }),
  );

  app.post(
    '/routes/clear',
    {
      schema: {
        tags: ['Alokasi'],
        summary: 'Jalan kembali normal: hapus tanda rute',
        body: RouteKey,
        response: { 200: Ok },
      },
      preHandler,
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { warehouseId, poskoId } = request.body;
        const removed = await first(
          tx,
          `DELETE FROM route_conditions WHERE warehouse_id = $1 AND posko_id = $2
           RETURNING blocked, road_km::float8 AS "roadKm", note`,
          [warehouseId, poskoId],
        );
        if (!removed) throw notFound('Tanda rute');
        await appendAudit(tx, {
          actorId: user.id,
          action: 'HAPUS_TANDA_RUTE',
          entity: 'rute',
          entityId: `${warehouseId}-${poskoId}`,
          detail: { before: removed },
        });
        return { ok: true as const };
      }),
  );
}
