import {
  AdjustStockInput,
  coverageDays,
  DistributeInput,
  Movement,
  Ok,
  ReceiveStockInput,
  StockRow,
} from '@siaga/shared';
import { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow, assertLocation, currentUser } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, type Queryable, rows, type Tx } from '../lib/db.ts';
import { invalid } from '../lib/errors.ts';
import { changeStock } from '../lib/stock.ts';
import type { App, Context } from './types.ts';

/** Saldo per lokasi dan barang, termasuk kiriman yang sudah dijanjikan ke posko (`inbound`). */
export async function stockRows(db: Queryable, locationId: number | null): Promise<StockRow[]> {
  const result = await rows<
    Omit<StockRow, 'coverageDays'> & { population: number; perPersonPerDay: number | null }
  >(
    db,
    `WITH inbound AS (
       SELECT s.posko_id, sl.item_id, sum(sl.quantity)::int AS quantity
       FROM shipments s JOIN shipment_lines sl ON sl.shipment_id = s.id
       WHERE s.status IN ('DISIAPKAN', 'DI_JALAN') GROUP BY 1, 2
     )
     SELECT l.id AS "locationId", i.id AS "itemId", l.population,
            i.per_person_per_day::float8 AS "perPersonPerDay",
            coalesce(b.on_hand, 0) AS "onHand", coalesce(b.reserved, 0) AS reserved,
            coalesce(n.quantity, 0) AS inbound
     FROM locations l CROSS JOIN items i
     LEFT JOIN stock_balances b ON b.location_id = l.id AND b.item_id = i.id
     LEFT JOIN inbound n ON n.posko_id = l.id AND n.item_id = i.id
     WHERE ($1::int IS NULL OR l.id = $1)
       -- Barang berstandar harian yang kosong di posko tetap ditampilkan: justru itu yang genting.
       AND (b.on_hand > 0 OR n.quantity > 0
            OR (l.type = 'POSKO' AND l.population > 0 AND i.per_person_per_day IS NOT NULL))
     ORDER BY l.id, i.name`,
    [locationId],
  );
  return result.map(({ population, perPersonPerDay, ...row }) => ({
    ...row,
    coverageDays: coverageDays(row.onHand, population, perPersonPerDay),
  }));
}

async function assertType(tx: Tx, locationId: number, type: 'GUDANG' | 'POSKO') {
  const row = await first<{ type: string }>(tx, 'SELECT type FROM locations WHERE id = $1', [
    locationId,
  ]);
  if (row?.type !== type) throw invalid(`Lokasi harus berupa ${type.toLowerCase()}`);
}

export function stockRoutes(app: App, { pool }: Context) {
  app.get(
    '/stock',
    { schema: { tags: ['Stok'], response: { 200: z.array(StockRow) } }, preHandler: allow(pool) },
    (request) => stockRows(pool, currentUser(request).locationId),
  );

  app.get(
    '/stock/movements',
    {
      schema: {
        tags: ['Stok'],
        querystring: z.object({ before: z.coerce.number().int().positive().optional() }),
        response: { 200: z.array(Movement) },
      },
      preHandler: allow(pool),
    },
    (request) =>
      rows<Movement>(
        pool,
        `SELECT m.id, m.location_id AS "locationId", m.item_id AS "itemId", m.kind, m.quantity,
                m.note, m.shipment_id AS "shipmentId", u.name AS "actorName",
                m.created_at AS "createdAt"
         FROM stock_movements m JOIN users u ON u.id = m.actor_id
         WHERE ($1::int IS NULL OR m.location_id = $1) AND ($2::int IS NULL OR m.id < $2)
         ORDER BY m.id DESC LIMIT 100`,
        [currentUser(request).locationId, request.query.before ?? null],
      ),
  );

  app.post(
    '/stock/receipts',
    {
      schema: {
        tags: ['Stok'],
        summary: 'Catat bantuan masuk ke gudang',
        body: ReceiveStockInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'GUDANG'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { locationId, source, note, lines } = request.body;
        assertLocation(user, locationId);
        await assertType(tx, locationId, 'GUDANG');
        await changeStock(
          tx,
          lines.map((l) => ({ locationId, itemId: l.itemId, onHand: l.quantity, reserved: 0 })),
          {
            kind: 'PENERIMAAN',
            note: [source, note].filter(Boolean).join(' · '),
            actorId: user.id,
          },
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'TERIMA_BANTUAN',
          entity: 'lokasi',
          entityId: locationId,
          detail: { source, note, lines },
        });
        return { ok: true as const };
      }),
  );

  app.post(
    '/stock/distributions',
    {
      schema: {
        tags: ['Stok'],
        summary: 'Catat pembagian barang dari posko ke pengungsi',
        body: DistributeInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'POSKO'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { locationId, note, lines } = request.body;
        assertLocation(user, locationId);
        await changeStock(
          tx,
          lines.map((l) => ({ locationId, itemId: l.itemId, onHand: -l.quantity, reserved: 0 })),
          { kind: 'DISTRIBUSI', note, actorId: user.id },
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'BAGIKAN_BANTUAN',
          entity: 'lokasi',
          entityId: locationId,
          detail: { note, lines },
        });
        return { ok: true as const };
      }),
  );

  app.post(
    '/stock/adjustments',
    {
      schema: {
        tags: ['Stok'],
        summary: 'Samakan saldo dengan hasil hitung fisik',
        body: AdjustStockInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'GUDANG', 'POSKO'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { locationId, itemId, countedQuantity, reason } = request.body;
        assertLocation(user, locationId);
        const balance = await first<{ onHand: number }>(
          tx,
          `SELECT on_hand AS "onHand" FROM stock_balances
           WHERE location_id = $1 AND item_id = $2 FOR UPDATE`,
          [locationId, itemId],
        );
        const before = balance?.onHand ?? 0;
        if (before === countedQuantity) throw invalid('Hasil hitung sama dengan saldo tercatat');
        await changeStock(
          tx,
          [{ locationId, itemId, onHand: countedQuantity - before, reserved: 0 }],
          { kind: 'PENYESUAIAN', note: reason, actorId: user.id },
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'SESUAIKAN_STOK',
          entity: 'lokasi',
          entityId: locationId,
          detail: { itemId, before, after: countedQuantity, reason },
        });
        return { ok: true as const };
      }),
  );
}
