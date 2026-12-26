import {
  DispatchInput,
  IdParams,
  Ok,
  ReceiveShipmentInput,
  Shipment,
  type User,
} from '@siaga/shared';
import { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow, assertLocation, currentUser } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, rows, type Tx } from '../lib/db.ts';
import { conflict, forbidden, invalid, notFound } from '../lib/errors.ts';
import { changeStock } from '../lib/stock.ts';
import { closeIfFulfilled } from './requests.ts';
import type { App, Context } from './types.ts';

interface Locked {
  id: number;
  requestId: number;
  warehouseId: number;
  poskoId: number;
  dispatchedBy: number | null;
}

/** Kunci pengiriman dan pastikan masih di tahap `expected` serta milik lokasi pengguna. */
async function lockShipment(
  tx: Tx,
  id: number,
  expected: Shipment['status'],
  side: 'warehouseId' | 'poskoId',
  user: User,
): Promise<Locked> {
  const row = await first<Locked & { status: string }>(
    tx,
    `SELECT id, request_id AS "requestId", warehouse_id AS "warehouseId", posko_id AS "poskoId",
            dispatched_by AS "dispatchedBy", status
     FROM shipments WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!row) throw notFound('Pengiriman');
  assertLocation(user, row[side]);
  if (row.status !== expected) {
    throw conflict(`Pengiriman #${id} sudah berstatus ${row.status.replace('_', ' ')}`);
  }
  return row;
}

const shipmentLines = (tx: Tx, id: number) =>
  rows<{ itemId: number; quantity: number }>(
    tx,
    'SELECT item_id AS "itemId", quantity FROM shipment_lines WHERE shipment_id = $1',
    [id],
  );

export function shipmentRoutes(app: App, { pool }: Context) {
  app.get(
    '/shipments',
    {
      schema: { tags: ['Pengiriman'], response: { 200: z.array(Shipment) } },
      preHandler: allow(pool),
    },
    (request) =>
      rows<Shipment>(
        pool,
        `WITH mine AS (
           SELECT * FROM shipments WHERE $1::int IS NULL OR warehouse_id = $1 OR posko_id = $1
         ), visible AS (
           SELECT * FROM mine WHERE status IN ('DISIAPKAN', 'DI_JALAN')
           UNION ALL
           (SELECT * FROM mine WHERE status IN ('DITERIMA', 'DIBATALKAN') ORDER BY id DESC LIMIT 200)
         )
         SELECT s.id, s.request_id AS "requestId", s.warehouse_id AS "warehouseId",
                s.posko_id AS "poskoId", s.status, s.driver_name AS "driverName", s.vehicle,
                s.receiver_name AS "receiverName", s.receipt_note AS "receiptNote",
                s.created_at AS "createdAt", s.dispatched_at AS "dispatchedAt",
                s.received_at AS "receivedAt",
                (SELECT json_agg(json_build_object('itemId', item_id, 'quantity', quantity,
                                                   'received', received) ORDER BY item_id)
                 FROM shipment_lines WHERE shipment_id = s.id) AS lines
         FROM visible s ORDER BY s.id DESC`,
        [currentUser(request).locationId],
      ),
  );

  app.post(
    '/shipments/:id/dispatch',
    {
      schema: {
        tags: ['Pengiriman'],
        summary: 'Barang keluar dari gudang',
        params: IdParams,
        body: DispatchInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'GUDANG'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { driverName, vehicle } = request.body;
        const s = await lockShipment(tx, request.params.id, 'DISIAPKAN', 'warehouseId', user);
        const lines = await shipmentLines(tx, s.id);
        await tx.query(
          `UPDATE shipments SET status = 'DI_JALAN', driver_name = $2, vehicle = $3,
                  dispatched_by = $4, dispatched_at = now() WHERE id = $1`,
          [s.id, driverName, vehicle, user.id],
        );
        await changeStock(
          tx,
          lines.map((l) => ({
            locationId: s.warehouseId,
            itemId: l.itemId,
            onHand: -l.quantity,
            reserved: -l.quantity,
          })),
          { kind: 'PENGIRIMAN', note: '', actorId: user.id, shipmentId: s.id },
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'BERANGKATKAN_PENGIRIMAN',
          entity: 'pengiriman',
          entityId: s.id,
          detail: { driverName, vehicle, lines },
        });
        return { ok: true as const };
      }),
  );

  app.post(
    '/shipments/:id/receive',
    {
      schema: {
        tags: ['Pengiriman'],
        summary: 'Serah terima di posko',
        description: 'Jumlah yang kurang kembali menjadi sisa kebutuhan permintaan.',
        params: IdParams,
        body: ReceiveShipmentInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'POSKO'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { receiverName, note } = request.body;
        const s = await lockShipment(tx, request.params.id, 'DI_JALAN', 'poskoId', user);
        if (s.dispatchedBy === user.id) {
          throw forbidden('Yang memberangkatkan barang tidak boleh mengonfirmasi penerimaannya');
        }
        const received = new Map(request.body.lines.map((l) => [l.itemId, l.received]));
        const sent = await shipmentLines(tx, s.id);
        if (received.size !== sent.length || sent.some((l) => !received.has(l.itemId))) {
          throw invalid('Isi jumlah diterima untuk setiap barang yang dikirim');
        }
        const lines = sent.map((l) => ({ ...l, received: received.get(l.itemId) ?? 0 }));
        if (lines.some((l) => l.received > l.quantity)) {
          throw invalid('Jumlah diterima tidak boleh melebihi yang dikirim');
        }
        const missing = lines.some((l) => l.received < l.quantity);
        if (missing && !note) throw invalid('Jelaskan selisih barang di catatan');

        await tx.query('SELECT 1 FROM requests WHERE id = $1 FOR UPDATE', [s.requestId]);
        for (const l of lines) {
          await tx.query(
            'UPDATE shipment_lines SET received = $3 WHERE shipment_id = $1 AND item_id = $2',
            [s.id, l.itemId, l.received],
          );
        }
        await tx.query(
          `UPDATE shipments SET status = 'DITERIMA', receiver_name = $2, receipt_note = $3,
                  received_by = $4, received_at = now() WHERE id = $1`,
          [s.id, receiverName, note, user.id],
        );
        await closeIfFulfilled(tx, s.requestId);
        await changeStock(
          tx,
          lines
            .filter((l) => l.received > 0)
            .map((l) => ({
              locationId: s.poskoId,
              itemId: l.itemId,
              onHand: l.received,
              reserved: 0,
            })),
          { kind: 'SERAH_TERIMA', note, actorId: user.id, shipmentId: s.id },
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: missing ? 'TERIMA_DENGAN_SELISIH' : 'TERIMA_PENGIRIMAN',
          entity: 'pengiriman',
          entityId: s.id,
          detail: { receiverName, note, lines },
        });
        return { ok: true as const };
      }),
  );

  app.post(
    '/shipments/:id/cancel',
    {
      schema: {
        tags: ['Pengiriman'],
        summary: 'Batalkan sebelum berangkat dan lepaskan stok yang dikunci',
        params: IdParams,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const s = await lockShipment(tx, request.params.id, 'DISIAPKAN', 'warehouseId', user);
        const lines = await shipmentLines(tx, s.id);
        await tx.query(`UPDATE shipments SET status = 'DIBATALKAN' WHERE id = $1`, [s.id]);
        await changeStock(
          tx,
          lines.map((l) => ({
            locationId: s.warehouseId,
            itemId: l.itemId,
            onHand: 0,
            reserved: -l.quantity,
          })),
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'BATALKAN_PENGIRIMAN',
          entity: 'pengiriman',
          entityId: s.id,
          detail: { lines },
        });
        return { ok: true as const };
      }),
  );
}
