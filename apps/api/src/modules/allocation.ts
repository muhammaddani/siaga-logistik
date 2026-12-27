import {
  ApprovePlanInput,
  coverageDays,
  type DemandLine,
  Plan,
  planAllocation,
  type RouteRule,
  type SupplyLine,
} from '@siaga/shared';
import { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, insertId, rows, transaction } from '../lib/db.ts';
import { conflict, invalid } from '../lib/errors.ts';
import { notifyGrouped } from '../lib/push.ts';
import { roadDistances } from '../lib/routing.ts';
import { changeStock, pickBatches } from '../lib/stock.ts';
import { LINE_PROGRESS } from './requests.ts';
import type { App, Context } from './types.ts';

interface DemandRow extends Omit<DemandLine, 'coverageDays' | 'vulnerableShare' | 'location'> {
  lat: number;
  lng: number;
  population: number;
  vulnerable: number;
  perPersonPerDay: number | null;
  poskoStock: number;
}

export function allocationRoutes(app: App, { pool, config }: Context) {
  app.get(
    '/allocation/plan',
    {
      schema: {
        tags: ['Alokasi'],
        summary: 'Usulan pembagian stok gudang ke semua permintaan terbuka',
        response: { 200: Plan },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    async (request) => {
      const [demandRows, supplyRows, routes] = await transaction(
        pool,
        async (tx) =>
          [
            await rows<DemandRow>(
              tx,
              `SELECT r.id AS "requestId", r.posko_id AS "poskoId", p.item_id AS "itemId", r.urgency,
                    p.requested - p.in_progress - p.received AS outstanding,
                    l.lat, l.lng, l.population, l.vulnerable,
                    i.per_person_per_day::float8 AS "perPersonPerDay",
                    (coalesce((
                      SELECT sum(on_hand) FROM stock_balances b
                      WHERE b.location_id = r.posko_id AND b.item_id = p.item_id
                        AND b.expires_on > CURRENT_DATE), 0) + coalesce((
                      SELECT sum(sl.quantity) FROM shipments s
                      JOIN shipment_lines sl ON sl.shipment_id = s.id
                      WHERE s.posko_id = r.posko_id AND sl.item_id = p.item_id
                        AND s.status IN ('DISIAPKAN', 'DI_JALAN')), 0))::float8 AS "poskoStock"
             FROM requests r
             JOIN (${LINE_PROGRESS}) p ON p.request_id = r.id
             JOIN locations l ON l.id = r.posko_id
             JOIN items i ON i.id = p.item_id
             WHERE r.status = 'TERBUKA' AND p.requested > p.in_progress + p.received`,
            ),
            await rows<Omit<SupplyLine, 'location'> & { lat: number; lng: number }>(
              tx,
              `SELECT b.location_id AS "warehouseId", b.item_id AS "itemId",
                    sum(b.on_hand - b.reserved)::int AS available, l.lat, l.lng
             FROM stock_balances b JOIN locations l ON l.id = b.location_id
             WHERE l.type = 'GUDANG' AND l.active AND b.expires_on > CURRENT_DATE
             GROUP BY b.location_id, b.item_id, l.lat, l.lng
             HAVING sum(b.on_hand - b.reserved) > 0`,
            ),
            await rows<RouteRule>(
              tx,
              `SELECT warehouse_id AS "warehouseId", posko_id AS "poskoId", blocked,
                      road_km::float8 AS "roadKm" FROM route_conditions`,
            ),
          ] as const,
        'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
      );

      const demands = demandRows.map((d) => ({
        requestId: d.requestId,
        poskoId: d.poskoId,
        itemId: d.itemId,
        outstanding: d.outstanding,
        urgency: d.urgency,
        coverageDays: coverageDays(d.poskoStock, d.population, d.perPersonPerDay),
        vulnerableShare: d.population > 0 ? d.vulnerable / d.population : 0,
        location: { lat: d.lat, lng: d.lng },
      }));
      // Jarak lewat jalan dari peta, bila ada. Tanda koordinator (putus, jarak tempuh) selalu menang.
      const unique = <T extends { id: number }>(places: T[]) => [
        ...new Map(places.map((p) => [p.id, p])).values(),
      ];
      const road = await roadDistances(
        pool,
        config.routingUrl,
        unique(supplyRows.map((s) => ({ id: s.warehouseId, lat: s.lat, lng: s.lng }))),
        unique(demandRows.map((d) => ({ id: d.poskoId, lat: d.lat, lng: d.lng }))),
        request.log,
      );
      const marked = new Set(routes.map((r) => `${r.warehouseId}:${r.poskoId}`));
      const fromMap = [...road.km]
        .filter(([pair]) => !marked.has(pair))
        .map(([pair, km]) => {
          const [warehouseId = 0, poskoId = 0] = pair.split(':').map(Number);
          return { warehouseId, poskoId, blocked: false, roadKm: km };
        });
      const lines = planAllocation(
        demands,
        supplyRows.map(({ lat, lng, ...s }) => ({ ...s, location: { lat, lng } })),
        [...routes, ...fromMap],
      );

      const unmet = new Map<number, number>();
      for (const d of demands) unmet.set(d.itemId, (unmet.get(d.itemId) ?? 0) + d.outstanding);
      for (const l of lines) unmet.set(l.itemId, (unmet.get(l.itemId) ?? 0) - l.quantity);
      return {
        lines,
        routing: road.status,
        unmet: [...unmet].flatMap(([itemId, quantity]) =>
          quantity > 0 ? [{ itemId, quantity }] : [],
        ),
      };
    },
  );

  app.post(
    '/allocation/approve',
    {
      schema: {
        tags: ['Alokasi'],
        summary: 'Setujui pembagian: kunci stok dan buat pengiriman',
        body: ApprovePlanInput,
        response: { 201: z.object({ shipmentIds: z.array(z.number().int()) }) },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    async (request, reply) => {
      const { lines } = request.body;
      const result = await runCommand(pool, request, async (tx, user) => {
        const requestIds = [...new Set(lines.map((l) => l.requestId))];
        const warehouseIds = [...new Set(lines.map((l) => l.warehouseId))];

        // Kunci permintaan dulu: dua koordinator tidak bisa memenuhi kebutuhan yang sama dua kali.
        const open = await rows<{ id: number; poskoId: number }>(
          tx,
          `SELECT id, posko_id AS "poskoId" FROM requests
           WHERE id = ANY($1) AND status = 'TERBUKA' ORDER BY id FOR UPDATE`,
          [requestIds],
        );
        if (open.length !== requestIds.length) {
          throw conflict('Ada permintaan yang sudah tidak terbuka. Muat ulang usulan.');
        }
        const warehouses = await rows(
          tx,
          `SELECT id FROM locations WHERE id = ANY($1) AND type = 'GUDANG' AND active ORDER BY id FOR SHARE`,
          [warehouseIds],
        );
        if (warehouses.length !== warehouseIds.length) {
          throw invalid('Asal harus berupa gudang yang masih aktif');
        }
        // Jalan putus bisa ditandai saat koordinator lain sedang menimbang usulan lama.
        const poskoOf = new Map(open.map((r) => [r.id, r.poskoId]));
        const blocked = await first<{ warehouse: string; posko: string }>(
          tx,
          `SELECT w.name AS warehouse, p.name AS posko
           FROM route_conditions r JOIN locations w ON w.id = r.warehouse_id
           JOIN locations p ON p.id = r.posko_id
           JOIN unnest($1::int[], $2::int[]) AS l(warehouse_id, posko_id)
             ON l.warehouse_id = r.warehouse_id AND l.posko_id = r.posko_id
           WHERE r.blocked LIMIT 1`,
          [lines.map((l) => l.warehouseId), lines.map((l) => poskoOf.get(l.requestId))],
        );
        if (blocked) {
          throw conflict(
            `Jalan dari ${blocked.warehouse} ke ${blocked.posko} ditandai putus. Hitung ulang usulan.`,
          );
        }

        const outstanding = new Map(
          (
            await rows<{ key: string; quantity: number }>(
              tx,
              `SELECT request_id || ':' || item_id AS key,
                      requested - in_progress - received AS quantity
               FROM (${LINE_PROGRESS}) p WHERE request_id = ANY($1)`,
              [requestIds],
            )
          ).map((r) => [r.key, r.quantity]),
        );
        for (const line of lines) {
          const need = `${line.requestId}:${line.itemId}`;
          const left = (outstanding.get(need) ?? 0) - line.quantity;
          if (left < 0) {
            throw conflict(
              `Alokasi melebihi sisa kebutuhan permintaan #${line.requestId}. Muat ulang usulan.`,
            );
          }
          outstanding.set(need, left);
        }

        const picked = await pickBatches(
          tx,
          lines.map((l) => ({ ...l, locationId: l.warehouseId })),
        );
        await changeStock(
          tx,
          picked.map((p) => ({ ...p, onHand: 0, reserved: p.quantity })),
        );
        const shipments = new Map<string, typeof picked>();
        for (const line of picked) {
          const route = `${line.requestId}:${line.warehouseId}`;
          shipments.set(route, [...(shipments.get(route) ?? []), line]);
        }

        const created: { id: number; warehouseId: number; poskoId: number }[] = [];
        for (const group of shipments.values()) {
          const head = group[0];
          if (!head) continue;
          const id = await insertId(
            tx,
            `INSERT INTO shipments (request_id, warehouse_id, posko_id, created_by)
             VALUES ($1, $2, $3, $4) RETURNING id`,
            [head.requestId, head.warehouseId, poskoOf.get(head.requestId), user.id],
          );
          for (const line of group) {
            await tx.query(
              `INSERT INTO shipment_lines (shipment_id, item_id, expires_on, quantity)
               VALUES ($1, $2, coalesce($3::date, 'infinity'), $4)`,
              [id, line.itemId, line.expiresOn, line.quantity],
            );
          }
          created.push({
            id,
            warehouseId: head.warehouseId,
            poskoId: poskoOf.get(head.requestId) ?? 0,
          });
        }
        // Kabar ke tiap gudang asal: satu label per kiriman, digabung bila koordinator menyetujui beruntun.
        const poskoNames = new Map(
          (
            await rows<{ id: number; name: string }>(
              tx,
              'SELECT id, name FROM locations WHERE id = ANY($1)',
              [created.map((c) => c.poskoId)],
            )
          ).map((l) => [l.id, l.name]),
        );
        const perWarehouse = new Map<number, string[]>();
        for (const c of created) {
          const label = `#${c.id} ke ${poskoNames.get(c.poskoId) ?? 'posko'}`;
          perWarehouse.set(c.warehouseId, [...(perWarehouse.get(c.warehouseId) ?? []), label]);
        }
        for (const [warehouseId, labels] of perWarehouse) {
          await notifyGrouped(
            tx,
            user.id,
            { locationId: warehouseId },
            'siapkan',
            {
              title: 'Kiriman baru untuk disiapkan',
              body: `Pengiriman ${labels[0]} disetujui koordinator. Siapkan barangnya dan cetak surat jalan.`,
            },
            labels,
          );
        }
        const shipmentIds = created.map((c) => c.id);
        await appendAudit(tx, {
          actorId: user.id,
          action: 'SETUJUI_ALOKASI',
          entity: 'pengiriman',
          entityId: shipmentIds.join(','),
          detail: { lines },
        });
        return { shipmentIds };
      });
      return reply.code(201).send(result);
    },
  );
}
