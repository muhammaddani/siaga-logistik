import { first, type Tx } from './db.ts';
import { conflict } from './errors.ts';

export interface StockChange {
  locationId: number;
  itemId: number;
  onHand: number;
  reserved: number;
}

export interface MovementInfo {
  kind: 'PENERIMAAN' | 'PENGIRIMAN' | 'SERAH_TERIMA' | 'DISTRIBUSI' | 'PENYESUAIAN';
  note: string;
  actorId: number;
  shipmentId?: number;
}

/**
 * Satu-satunya pintu untuk mengubah stok. Saldo diubah dengan syarat di dalam UPDATE, jadi dua
 * transaksi bersamaan tidak bisa menjanjikan barang yang sama. Baris selalu dikunci dengan urutan
 * yang sama (lokasi, barang) agar tidak deadlock.
 */
export async function changeStock(
  tx: Tx,
  changes: StockChange[],
  movement?: MovementInfo,
): Promise<void> {
  const ordered = [...changes].sort((a, b) => a.locationId - b.locationId || a.itemId - b.itemId);
  for (const change of ordered) {
    const params = [change.locationId, change.itemId];
    await tx.query(
      `INSERT INTO stock_balances (location_id, item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      params,
    );
    const updated = await tx.query(
      `UPDATE stock_balances SET on_hand = on_hand + $3, reserved = reserved + $4
       WHERE location_id = $1 AND item_id = $2
         AND reserved + $4 >= 0 AND on_hand + $3 >= reserved + $4`,
      [...params, change.onHand, change.reserved],
    );
    if (updated.rowCount === 0) {
      const info = await first<{ item: string; location: string; available: number }>(
        tx,
        `SELECT i.name AS item, l.name AS location, b.on_hand - b.reserved AS available
         FROM stock_balances b JOIN items i ON i.id = b.item_id JOIN locations l ON l.id = b.location_id
         WHERE b.location_id = $1 AND b.item_id = $2`,
        params,
      );
      throw conflict(
        `Stok ${info?.item} di ${info?.location} tidak cukup (tersedia ${info?.available})`,
      );
    }
    if (movement && change.onHand !== 0) {
      await tx.query(
        `INSERT INTO stock_movements (location_id, item_id, kind, quantity, note, shipment_id, actor_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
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
