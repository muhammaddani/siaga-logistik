import { PeriodQuery, ReportSummary } from '@siaga/shared';
import { z } from 'zod';
import { allow, currentUser } from '../lib/auth.ts';
import { toCsv } from '../lib/csv.ts';
import { expiry, first, rows } from '../lib/db.ts';
import type { App, Context } from './types.ts';

/** Kedua ujung tanggal ikut dihitung, menurut zona waktu sesi database. */
const within = (column: string) => `${column} >= $1::date AND ${column} < $2::date + 1`;
const localTime = (column: string) => `to_char(${column}, 'YYYY-MM-DD HH24:MI')`;

export function reportRoutes(app: App, { pool }: Context) {
  app.get(
    '/reports/summary',
    {
      schema: {
        tags: ['Laporan'],
        summary: 'Ringkasan penyaluran dalam satu periode',
        querystring: PeriodQuery,
        response: { 200: ReportSummary },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    async (request) => {
      const period = [request.query.from, request.query.to];
      const [items, requests, durations] = await Promise.all([
        rows<ReportSummary['items'][number]>(
          pool,
          `WITH moved AS (
             SELECT item_id,
               coalesce(sum(quantity) FILTER (WHERE kind = 'PENERIMAAN'), 0) AS received,
               coalesce(-sum(quantity) FILTER (WHERE kind = 'PENGIRIMAN'), 0) AS dispatched,
               coalesce(sum(quantity) FILTER (WHERE kind = 'SERAH_TERIMA'), 0) AS delivered,
               coalesce(-sum(quantity) FILTER (WHERE kind = 'DISTRIBUSI'), 0) AS distributed,
               coalesce(-sum(quantity) FILTER (WHERE kind = 'PEMUSNAHAN'), 0) AS disposed,
               coalesce(sum(quantity) FILTER (WHERE kind = 'PENYESUAIAN'), 0) AS adjusted
             FROM stock_movements WHERE ${within('created_at')} GROUP BY item_id
           ), lost AS (
             SELECT sl.item_id, sum(sl.quantity - sl.received) AS quantity
             FROM shipments s JOIN shipment_lines sl ON sl.shipment_id = s.id
             WHERE s.status = 'DITERIMA' AND ${within('s.received_at')} GROUP BY sl.item_id
           )
           SELECT i.id AS "itemId", coalesce(m.received, 0)::float8 AS received,
                  coalesce(m.dispatched, 0)::float8 AS dispatched,
                  coalesce(m.delivered, 0)::float8 AS delivered,
                  coalesce(m.distributed, 0)::float8 AS distributed,
                  coalesce(m.disposed, 0)::float8 AS disposed,
                  coalesce(m.adjusted, 0)::float8 AS adjusted,
                  coalesce(lost.quantity, 0)::float8 AS "lostInTransit"
           FROM items i LEFT JOIN moved m ON m.item_id = i.id LEFT JOIN lost ON lost.item_id = i.id
           WHERE m.item_id IS NOT NULL OR lost.item_id IS NOT NULL ORDER BY i.name`,
          period,
        ),
        first<ReportSummary['requests']>(
          pool,
          `SELECT count(*)::int AS created,
                  count(*) FILTER (WHERE status = 'TERPENUHI')::int AS fulfilled,
                  count(*) FILTER (WHERE status = 'DIBATALKAN')::int AS cancelled
           FROM requests WHERE ${within('created_at')}`,
          period,
        ),
        first<ReportSummary['medianHours']>(
          pool,
          `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY
                    extract(epoch FROM s.received_at - r.created_at) / 3600) AS "requestToDelivery",
                  percentile_cont(0.5) WITHIN GROUP (ORDER BY
                    extract(epoch FROM s.received_at - s.dispatched_at) / 3600)
                    AS "dispatchToDelivery"
           FROM shipments s JOIN requests r ON r.id = s.request_id
           WHERE s.status = 'DITERIMA' AND ${within('s.received_at')}`,
          period,
        ),
      ]);
      return {
        items,
        requests: requests ?? { created: 0, fulfilled: 0, cancelled: 0 },
        medianHours: durations ?? { requestToDelivery: null, dispatchToDelivery: null },
      };
    },
  );

  /** Unduhan mengikuti hak lihat: petugas hanya mendapat data lokasinya. */
  const download = (name: string, summary: string, header: string[], sql: string) =>
    app.get(
      `/reports/${name}.csv`,
      {
        schema: {
          tags: ['Laporan'],
          summary,
          querystring: PeriodQuery,
          produces: ['text/csv'],
          response: { 200: z.string() },
        },
        preHandler: allow(pool),
        serializerCompiler: () => (data) => String(data),
      },
      async (request, reply) => {
        const { from, to } = request.query;
        const result = await pool.query({
          text: sql,
          values: [from, to, currentUser(request).locationId],
          rowMode: 'array',
        });
        reply
          .type('text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="${name}-${from}-${to}.csv"`);
        return toCsv(header, result.rows);
      },
    );

  download(
    'pergerakan-stok',
    'Semua keluar masuk barang',
    [
      'ID',
      'Waktu',
      'Lokasi',
      'Kode',
      'Barang',
      'Satuan',
      'Kedaluwarsa',
      'Kejadian',
      'Jumlah',
      'Pengiriman',
      'Catatan',
      'Petugas',
    ],
    `SELECT m.id, ${localTime('m.created_at')}, l.name, i.sku, i.name, i.unit,
            ${expiry('m.expires_on')}, m.kind, m.quantity, m.shipment_id, m.note, u.name
     FROM stock_movements m JOIN locations l ON l.id = m.location_id
     JOIN items i ON i.id = m.item_id JOIN users u ON u.id = m.actor_id
     WHERE ${within('m.created_at')} AND ($3::int IS NULL OR m.location_id = $3) ORDER BY m.id`,
  );

  download(
    'pengiriman',
    'Pengiriman per barang, termasuk selisih',
    [
      'Pengiriman',
      'Permintaan',
      'Status',
      'Dari',
      'Ke',
      'Barang',
      'Satuan',
      'Kedaluwarsa',
      'Dikirim',
      'Diterima',
      'Selisih',
      'Dibuat',
      'Berangkat',
      'Tiba',
      'Sopir',
      'Kendaraan',
      'Penerima',
      'Catatan',
      'Foto berangkat',
      'Foto tiba',
    ],
    `SELECT s.id, s.request_id, s.status, w.name, p.name, i.name, i.unit, ${expiry('sl.expires_on')},
            sl.quantity, sl.received, sl.quantity - sl.received, ${localTime('s.created_at')},
            ${localTime('s.dispatched_at')}, ${localTime('s.received_at')},
            s.driver_name, s.vehicle, s.receiver_name, s.receipt_note,
            (SELECT count(*)::int FROM shipment_photos WHERE shipment_id = s.id AND stage = 'BERANGKAT'),
            (SELECT count(*)::int FROM shipment_photos WHERE shipment_id = s.id AND stage = 'TIBA')
     FROM shipments s JOIN shipment_lines sl ON sl.shipment_id = s.id
     JOIN locations w ON w.id = s.warehouse_id JOIN locations p ON p.id = s.posko_id
     JOIN items i ON i.id = sl.item_id
     WHERE ${within('s.created_at')}
       AND ($3::int IS NULL OR s.warehouse_id = $3 OR s.posko_id = $3) ORDER BY s.id, i.name`,
  );
}
