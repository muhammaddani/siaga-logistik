import { AidRequest, Created, CreateRequestInput, IdParams, Ok } from '@siaga/shared';
import { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow, assertLocation, currentUser } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, insertId, rows, type Tx } from '../lib/db.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import { notifyCentral } from '../lib/push.ts';
import type { App, Context } from './types.ts';

/** Kemajuan tiap baris permintaan. Sisa kebutuhan = requested - in_progress - received. */
export const LINE_PROGRESS = `
  SELECT rl.request_id, rl.item_id, rl.quantity AS requested,
         coalesce(sum(sl.quantity) FILTER (WHERE s.status IN ('DISIAPKAN', 'DI_JALAN')), 0)::int
           AS in_progress,
         coalesce(sum(sl.received) FILTER (WHERE s.status = 'DITERIMA'), 0)::int AS received
  FROM request_lines rl
  LEFT JOIN shipments s ON s.request_id = rl.request_id
  LEFT JOIN shipment_lines sl ON sl.shipment_id = s.id AND sl.item_id = rl.item_id
  GROUP BY rl.request_id, rl.item_id, rl.quantity`;

/** Tandai terpenuhi bila semua barang sudah benar-benar diterima, bukan sekadar dikirim. */
export async function closeIfFulfilled(tx: Tx, requestId: number): Promise<void> {
  await tx.query(
    `UPDATE requests SET status = 'TERPENUHI'
     WHERE id = $1 AND status = 'TERBUKA'
       AND NOT EXISTS (SELECT 1 FROM (${LINE_PROGRESS}) p
                       WHERE p.request_id = $1 AND p.received < p.requested)`,
    [requestId],
  );
}

export function requestRoutes(app: App, { pool }: Context) {
  app.get(
    '/requests',
    {
      schema: { tags: ['Permintaan'], response: { 200: z.array(AidRequest) } },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'POSKO'),
    },
    (request) =>
      // Semua yang masih terbuka selalu tampil; riwayat yang selesai dibatasi 200 terakhir.
      rows<AidRequest>(
        pool,
        `WITH visible AS (
           SELECT * FROM requests WHERE ($1::int IS NULL OR posko_id = $1) AND status = 'TERBUKA'
           UNION ALL
           (SELECT * FROM requests WHERE ($1::int IS NULL OR posko_id = $1) AND status <> 'TERBUKA'
            ORDER BY id DESC LIMIT 200)
         )
         SELECT r.id, r.posko_id AS "poskoId", r.urgency, r.status, r.note,
                u.name AS "createdByName", r.created_at AS "createdAt", p.lines
         FROM visible r JOIN users u ON u.id = r.created_by
         JOIN (SELECT request_id, json_agg(json_build_object('itemId', item_id,
                        'requested', requested, 'inProgress', in_progress, 'received', received)
                        ORDER BY item_id) AS lines
               FROM (${LINE_PROGRESS}) x GROUP BY request_id) p ON p.request_id = r.id
         ORDER BY r.id DESC`,
        [currentUser(request).locationId],
      ),
  );

  app.post(
    '/requests',
    {
      schema: { tags: ['Permintaan'], body: CreateRequestInput, response: { 201: Created } },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'POSKO'),
    },
    async (request, reply) => {
      const { poskoId, urgency, note, lines } = request.body;
      const result = await runCommand(pool, request, async (tx, user) => {
        assertLocation(user, poskoId);
        // FOR SHARE: posko tidak bisa ditutup di tengah pencatatan.
        const posko = await first<{ name: string }>(
          tx,
          `SELECT name FROM locations WHERE id = $1 AND type = 'POSKO' AND active FOR SHARE`,
          [poskoId],
        );
        if (!posko) throw invalid('Permintaan hanya bisa dibuat untuk posko yang masih aktif');
        const id = await insertId(
          tx,
          `INSERT INTO requests (posko_id, urgency, note, created_by) VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [poskoId, urgency, note, user.id],
        );
        for (const line of lines) {
          await tx.query(
            'INSERT INTO request_lines (request_id, item_id, quantity) VALUES ($1, $2, $3)',
            [id, line.itemId, line.quantity],
          );
        }
        if (urgency === 'KRITIS') {
          await notifyCentral(
            tx,
            user.id,
            'kritis',
            {
              title: 'Permintaan kritis',
              body: `#${id} ${posko.name}: ${lines.length} jenis barang. ${note}`.trim(),
            },
            `#${id} ${posko.name}`,
          );
        }
        await appendAudit(tx, {
          actorId: user.id,
          action: 'BUAT_PERMINTAAN',
          entity: 'permintaan',
          entityId: id,
          detail: { poskoId, urgency, note, lines },
        });
        return { id };
      });
      return reply.code(201).send(result);
    },
  );

  app.post(
    '/requests/:id/cancel',
    {
      schema: { tags: ['Permintaan'], params: IdParams, response: { 200: Ok } },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'POSKO'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { id } = request.params;
        const row = await first<{ poskoId: number; status: string }>(
          tx,
          'SELECT posko_id AS "poskoId", status FROM requests WHERE id = $1 FOR UPDATE',
          [id],
        );
        if (!row) throw notFound('Permintaan');
        assertLocation(user, row.poskoId);
        if (row.status !== 'TERBUKA') throw conflict('Permintaan ini sudah selesai');
        const active = await first(
          tx,
          `SELECT 1 FROM shipments WHERE request_id = $1 AND status IN ('DISIAPKAN', 'DI_JALAN')
           LIMIT 1`,
          [id],
        );
        if (active) throw conflict('Masih ada pengiriman berjalan untuk permintaan ini');
        await tx.query(`UPDATE requests SET status = 'DIBATALKAN' WHERE id = $1`, [id]);
        await appendAudit(tx, {
          actorId: user.id,
          action: 'BATALKAN_PERMINTAAN',
          entity: 'permintaan',
          entityId: id,
          detail: {},
        });
        return { ok: true as const };
      }),
  );
}
