import {
  AdjustStockInput,
  coverageDays,
  DisposeInput,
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
import { expiry, first, type Queryable, rows, type Tx } from '../lib/db.ts';
import { invalid } from '../lib/errors.ts';
import { changeStock, pickBatches } from '../lib/stock.ts';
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
     ), balance AS (
       SELECT location_id, item_id, sum(on_hand)::int AS on_hand, sum(reserved)::int AS reserved,
              coalesce(sum(on_hand) FILTER (WHERE expires_on > CURRENT_DATE), 0)::int AS usable,
              json_agg(json_build_object('expiresOn', ${expiry('expires_on')},
                'onHand', on_hand, 'reserved', reserved) ORDER BY expires_on) AS batches
       FROM stock_balances WHERE on_hand > 0 GROUP BY 1, 2
     )
     SELECT l.id AS "locationId", i.id AS "itemId", l.population,
            i.per_person_per_day::float8 AS "perPersonPerDay",
            coalesce(b.on_hand, 0) AS "onHand", coalesce(b.usable, 0) AS usable,
            coalesce(b.reserved, 0) AS reserved, coalesce(n.quantity, 0) AS inbound,
            coalesce(b.batches, '[]'::json) AS batches
     FROM locations l CROSS JOIN items i
     LEFT JOIN balance b ON b.location_id = l.id AND b.item_id = i.id
     LEFT JOIN inbound n ON n.posko_id = l.id AND n.item_id = i.id
     WHERE ($1::int IS NULL OR l.id = $1)
       -- Barang berstandar harian yang kosong di posko tetap ditampilkan: justru itu yang genting.
       AND (b.on_hand > 0 OR n.quantity > 0
            OR (l.type = 'POSKO' AND l.active AND l.population > 0
                AND i.per_person_per_day IS NOT NULL))
     ORDER BY l.id, i.name`,
    [locationId],
  );
  return result.map(({ population, perPersonPerDay, ...row }) => ({
    ...row,
    coverageDays: coverageDays(row.usable, population, perPersonPerDay),
  }));
}

/** Aturan tanggal kedaluwarsa untuk barang yang baru masuk ke sistem. */
async function assertExpiry(tx: Tx, lines: { itemId: number; expiresOn: string | null }[]) {
  const items = await rows<{ id: number; name: string; tracksExpiry: boolean }>(
    tx,
    'SELECT id, name, tracks_expiry AS "tracksExpiry" FROM items WHERE id = ANY($1)',
    [lines.map((l) => l.itemId)],
  );
  const today = await first<{ today: string }>(
    tx,
    `SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS today`,
  );
  for (const line of lines) {
    const item = items.find((i) => i.id === line.itemId);
    if (!item) throw invalid('Barang tidak ditemukan');
    if (item.tracksExpiry && !line.expiresOn) {
      throw invalid(`${item.name} wajib diisi tanggal kedaluwarsanya`);
    }
    if (!item.tracksExpiry && line.expiresOn) {
      throw invalid(`${item.name} tidak memakai tanggal kedaluwarsa`);
    }
    if (line.expiresOn && today && line.expiresOn <= today.today) {
      throw invalid(`${item.name} sudah kedaluwarsa dan tidak boleh diterima`);
    }
  }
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
        `SELECT m.id, m.location_id AS "locationId", m.item_id AS "itemId",
                ${expiry('m.expires_on')} AS "expiresOn", m.kind, m.quantity,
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
        // FOR SHARE: gudang tidak bisa ditutup di tengah pencatatan.
        const warehouse = await first(
          tx,
          `SELECT 1 FROM locations WHERE id = $1 AND type = 'GUDANG' AND active FOR SHARE`,
          [locationId],
        );
        if (!warehouse) throw invalid('Lokasi harus berupa gudang yang masih aktif');
        await assertExpiry(tx, lines);
        await changeStock(
          tx,
          lines.map((l) => ({
            locationId,
            itemId: l.itemId,
            expiresOn: l.expiresOn,
            onHand: l.quantity,
            reserved: 0,
          })),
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
        description: 'Stok yang lebih dulu kedaluwarsa dianggap dibagikan lebih dulu.',
        body: DistributeInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'POSKO'),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { locationId, note, lines } = request.body;
        assertLocation(user, locationId);
        const picked = await pickBatches(
          tx,
          lines.map((l) => ({ ...l, locationId })),
        );
        await changeStock(
          tx,
          picked.map((p) => ({
            locationId,
            itemId: p.itemId,
            expiresOn: p.expiresOn,
            onHand: -p.quantity,
            reserved: 0,
          })),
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
        summary: 'Samakan saldo satu tumpukan dengan hasil hitung fisik',
        body: AdjustStockInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { locationId, itemId, expiresOn, countedQuantity, reason } = request.body;
        assertLocation(user, locationId);
        const open = await first(tx, 'SELECT 1 FROM locations WHERE id = $1 AND active FOR SHARE', [
          locationId,
        ]);
        if (!open) throw invalid('Lokasi ini sudah ditutup');
        const balance = await first<{ onHand: number }>(
          tx,
          `SELECT on_hand AS "onHand" FROM stock_balances
           WHERE location_id = $1 AND item_id = $2 AND expires_on = $3 FOR UPDATE`,
          [locationId, itemId, expiresOn ?? 'infinity'],
        );
        if (!balance) await assertExpiry(tx, [{ itemId, expiresOn }]);
        const before = balance?.onHand ?? 0;
        if (before === countedQuantity) throw invalid('Hasil hitung sama dengan saldo tercatat');
        await changeStock(
          tx,
          [{ locationId, itemId, expiresOn, onHand: countedQuantity - before, reserved: 0 }],
          { kind: 'PENYESUAIAN', note: reason, actorId: user.id },
        );
        await appendAudit(tx, {
          actorId: user.id,
          action: 'SESUAIKAN_STOK',
          entity: 'lokasi',
          entityId: locationId,
          detail: { itemId, expiresOn, before, after: countedQuantity, reason },
        });
        return { ok: true as const };
      }),
  );

  app.post(
    '/stock/disposals',
    {
      schema: {
        tags: ['Stok'],
        summary: 'Catat pemusnahan barang rusak atau kedaluwarsa',
        body: DisposeInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool),
    },
    (request) =>
      runCommand(pool, request, async (tx, user) => {
        const { locationId, itemId, expiresOn, quantity, reason } = request.body;
        assertLocation(user, locationId);
        const balance = await first<{ free: number }>(
          tx,
          `SELECT on_hand - reserved AS free FROM stock_balances
           WHERE location_id = $1 AND item_id = $2 AND expires_on = $3 FOR UPDATE`,
          [locationId, itemId, expiresOn ?? 'infinity'],
        );
        const free = balance?.free ?? 0;
        if (quantity > free) {
          throw invalid(
            `Hanya ${free} yang bisa dimusnahkan. Barang yang dikunci untuk pengiriman harus dilepas dulu.`,
          );
        }
        await changeStock(tx, [{ locationId, itemId, expiresOn, onHand: -quantity, reserved: 0 }], {
          kind: 'PEMUSNAHAN',
          note: reason,
          actorId: user.id,
        });
        await appendAudit(tx, {
          actorId: user.id,
          action: 'MUSNAHKAN_STOK',
          entity: 'lokasi',
          entityId: locationId,
          detail: { itemId, expiresOn, quantity, reason },
        });
        return { ok: true as const };
      }),
  );
}
