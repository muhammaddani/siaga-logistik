import { expiry, first, rows, type Tx } from './db.ts';
import { conflict, invalid } from './errors.ts';

/** Satu tumpukan barang: lokasi, jenis, dan tanggal kedaluwarsa (null = tidak kedaluwarsa). */
export interface Batch {
  locationId: number;
  itemId: number;
  expiresOn: string | null;
}

export interface StockChange extends Batch {
  onHand: number;
  reserved: number;
}

export interface MovementInfo {
  kind: 'PENERIMAAN' | 'PENGIRIMAN' | 'SERAH_TERIMA' | 'DISTRIBUSI' | 'PENYESUAIAN' | 'PEMUSNAHAN';
  note: string;
  actorId: number;
  shipmentId?: number;
}

const FOREVER = 'infinity';
const byBatch = (a: Batch, b: Batch) =>
  a.locationId - b.locationId ||
  a.itemId - b.itemId ||
  (a.expiresOn ?? FOREVER).localeCompare(b.expiresOn ?? FOREVER);

/**
 * Satu-satunya pintu untuk mengubah stok. Saldo diubah dengan syarat di dalam UPDATE, jadi dua
 * transaksi bersamaan tidak bisa menjanjikan barang yang sama. Baris selalu dikunci dengan urutan
 * yang sama (lokasi, barang, kedaluwarsa) agar tidak deadlock.
 */
export async function changeStock(
  tx: Tx,
  changes: StockChange[],
  movement?: MovementInfo,
): Promise<void> {
  for (const change of [...changes].sort(byBatch)) {
    const params = [change.locationId, change.itemId, change.expiresOn ?? FOREVER];
    await tx.query(
      `INSERT INTO stock_balances (location_id, item_id, expires_on) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      params,
    );
    const updated = await tx.query(
      `UPDATE stock_balances SET on_hand = on_hand + $4, reserved = reserved + $5
       WHERE location_id = $1 AND item_id = $2 AND expires_on = $3
         AND reserved + $5 >= 0 AND on_hand + $4 >= reserved + $5`,
      [...params, change.onHand, change.reserved],
    );
    if (updated.rowCount === 0) throw await shortage(tx, change);
    if (movement && change.onHand !== 0) {
      await tx.query(
        `INSERT INTO stock_movements
           (location_id, item_id, expires_on, kind, quantity, note, shipment_id, actor_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          ...params,
          movement.kind,
          change.onHand,
          movement.note,
          movement.shipmentId ?? null,
          movement.actorId,
        ],
      );
    }
  }
}

async function shortage(tx: Tx, { locationId, itemId }: Batch) {
  const info = await first<{ item: string; location: string; available: number }>(
    tx,
    `SELECT i.name AS item, l.name AS location,
            coalesce((SELECT sum(on_hand - reserved) FROM stock_balances
                      WHERE location_id = l.id AND item_id = i.id
                        AND expires_on > CURRENT_DATE), 0)::int AS available
     FROM items i, locations l WHERE i.id = $2 AND l.id = $1`,
    [locationId, itemId],
  );
  return info
    ? conflict(
        `Stok ${info.item} yang layak di ${info.location} tidak cukup (tersedia ${info.available})`,
      )
    : invalid('Barang tidak ditemukan');
}

/**
 * Pilih stok yang lebih dulu kedaluwarsa (FEFO) untuk setiap kebutuhan, lalu kunci barisnya.
 * Barang yang masa pakainya habis hari ini atau sebelumnya tidak pernah dipilih.
 */
export async function pickBatches<
  T extends { locationId: number; itemId: number; quantity: number },
>(tx: Tx, needs: T[]): Promise<(T & Batch)[]> {
  const shelves = new Map<string, { expiresOn: string | null; available: number }[]>();
  const ordered = [...needs].sort((a, b) => a.locationId - b.locationId || a.itemId - b.itemId);
  const picked: (T & Batch)[] = [];
  for (const need of ordered) {
    const key = `${need.locationId}:${need.itemId}`;
    let shelf = shelves.get(key);
    if (!shelf) {
      shelf = await rows<{ expiresOn: string | null; available: number }>(
        tx,
        `SELECT ${expiry('expires_on')} AS "expiresOn", on_hand - reserved AS available
         FROM stock_balances
         WHERE location_id = $1 AND item_id = $2 AND expires_on > CURRENT_DATE
         ORDER BY expires_on FOR UPDATE`,
        [need.locationId, need.itemId],
      );
      shelves.set(key, shelf);
    }
    let left = need.quantity;
    for (const batch of shelf) {
      const quantity = Math.min(left, batch.available);
      if (quantity <= 0) continue;
      batch.available -= quantity;
      left -= quantity;
      picked.push({ ...need, expiresOn: batch.expiresOn, quantity });
    }
    if (left > 0) throw await shortage(tx, { ...need, expiresOn: null });
  }
  return picked;
}
