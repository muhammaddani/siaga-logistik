import type { FastifyBaseLogger } from 'fastify';
import { type Pool, rows } from './db.ts';

export interface Place {
  id: number;
  lat: number;
  lng: number;
}

/** Hasil perhitungan jarak: dari peta, sebagian dari peta, atau tidak ada peta sama sekali. */
export type RoutingStatus = 'PETA' | 'GARIS_LURUS' | 'PETA_GAGAL';

/** Jarak yang lebih tua dari ini dihitung ulang: jalan baru atau perubahan data peta. */
const MAX_AGE_DAYS = 7;
/** Batas bawaan OSRM untuk /table adalah 100 titik; sisakan ruang. */
const CHUNK = 40;
/**
 * OSRM menempelkan setiap titik ke jalan terdekat di petanya, sejauh apa pun. Titik yang lebih
 * jauh dari ini ke jalan mana pun dianggap di luar peta (misalnya peta wilayah lain yang
 * disiapkan), dan jaraknya memakai garis lurus, bukan jarak antara dua jalan yang salah.
 */
const MAX_SNAP_METERS = 5000;
const TIMEOUT_MS = 8000;

const key = (warehouseId: number, poskoId: number) => `${warehouseId}:${poskoId}`;

/**
 * Jarak lewat jalan dari setiap gudang ke setiap posko, dari layanan peta yang kompatibel OSRM
 * (`/table/v1/driving`). Jarak tersimpan dipakai ulang; yang belum ada diminta ke peta. Bila peta
 * tidak terjangkau, hasilnya yang sudah tersimpan saja dan usulan memakai garis lurus untuk sisanya.
 */
export async function roadDistances(
  pool: Pool,
  routingUrl: string | undefined,
  warehouses: Place[],
  poskos: Place[],
  log?: FastifyBaseLogger,
  fetcher: typeof fetch = fetch,
): Promise<{ km: Map<string, number>; status: RoutingStatus }> {
  const km = new Map<string, number>();
  if (!routingUrl || warehouses.length === 0 || poskos.length === 0) {
    return { km, status: 'GARIS_LURUS' };
  }
  const cached = await rows<{
    warehouseId: number;
    poskoId: number;
    km: number | null;
    fresh: boolean;
  }>(
    pool,
    `SELECT d.warehouse_id AS "warehouseId", d.posko_id AS "poskoId", d.km::float8 AS km,
            d.warehouse_lat = w.lat AND d.warehouse_lng = w.lng AND d.posko_lat = p.lat
              AND d.posko_lng = p.lng AND d.computed_at > now() - make_interval(days => $3) AS fresh
     FROM road_distances d JOIN locations w ON w.id = d.warehouse_id JOIN locations p ON p.id = d.posko_id
     WHERE d.warehouse_id = ANY($1) AND d.posko_id = ANY($2)`,
    [warehouses.map((w) => w.id), poskos.map((p) => p.id), MAX_AGE_DAYS],
  );
  const known = new Set<string>();
  for (const c of cached) {
    if (!c.fresh) continue;
    known.add(key(c.warehouseId, c.poskoId));
    if (c.km !== null) km.set(key(c.warehouseId, c.poskoId), c.km);
  }
  const missingWarehouses = warehouses.filter((w) =>
    poskos.some((p) => !known.has(key(w.id, p.id))),
  );
  const missingPoskos = poskos.filter((p) => warehouses.some((w) => !known.has(key(w.id, p.id))));
  if (missingWarehouses.length === 0) return { km, status: 'PETA' };

  try {
    const fresh: { w: Place; p: Place; km: number | null }[] = [];
    for (let i = 0; i < missingWarehouses.length; i += CHUNK) {
      for (let j = 0; j < missingPoskos.length; j += CHUNK) {
        const sources = missingWarehouses.slice(i, i + CHUNK);
        const destinations = missingPoskos.slice(j, j + CHUNK);
        const points = [...sources, ...destinations].map((p) => `${p.lng},${p.lat}`).join(';');
        const url = new URL(
          `table/v1/driving/${points}`,
          routingUrl.endsWith('/') ? routingUrl : `${routingUrl}/`,
        );
        url.searchParams.set('sources', sources.map((_, n) => n).join(';'));
        url.searchParams.set(
          'destinations',
          destinations.map((_, n) => sources.length + n).join(';'),
        );
        url.searchParams.set('annotations', 'distance');
        const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        const body = (await response.json()) as {
          code?: string;
          distances?: (number | null)[][];
          sources?: { distance?: number }[];
          destinations?: { distance?: number }[];
        };
        if (!response.ok || body.code !== 'Ok' || !body.distances) {
          throw new Error(`Layanan peta menjawab ${response.status} ${body.code ?? ''}`);
        }
        const onMap = (waypoint: { distance?: number } | undefined) =>
          (waypoint?.distance ?? 0) <= MAX_SNAP_METERS;
        const outside = [
          ...sources.filter((_, a) => !onMap(body.sources?.[a])),
          ...destinations.filter((_, b) => !onMap(body.destinations?.[b])),
        ];
        if (outside.length > 0) {
          log?.warn(
            { locations: outside.map((p) => p.id) },
            'Lokasi di luar peta yang disiapkan; jaraknya memakai garis lurus',
          );
        }
        sources.forEach((w, a) => {
          destinations.forEach((p, b) => {
            const snapped = onMap(body.sources?.[a]) && onMap(body.destinations?.[b]);
            const meters = snapped ? body.distances?.[a]?.[b] : null;
            fresh.push({
              w,
              p,
              km: typeof meters === 'number' ? Math.round(meters / 100) / 10 : null,
            });
          });
        });
      }
    }
    for (const f of fresh) if (f.km !== null) km.set(key(f.w.id, f.p.id), f.km);
    if (fresh.length) {
      await pool.query(
        `INSERT INTO road_distances (warehouse_id, posko_id, km, warehouse_lat, warehouse_lng, posko_lat, posko_lng)
         SELECT * FROM unnest($1::int[], $2::int[], $3::numeric[], $4::float8[], $5::float8[], $6::float8[], $7::float8[])
         ON CONFLICT (warehouse_id, posko_id) DO UPDATE SET km = excluded.km,
           warehouse_lat = excluded.warehouse_lat, warehouse_lng = excluded.warehouse_lng,
           posko_lat = excluded.posko_lat, posko_lng = excluded.posko_lng, computed_at = now()`,
        [
          fresh.map((f) => f.w.id),
          fresh.map((f) => f.p.id),
          fresh.map((f) => f.km),
          fresh.map((f) => f.w.lat),
          fresh.map((f) => f.w.lng),
          fresh.map((f) => f.p.lat),
          fresh.map((f) => f.p.lng),
        ],
      );
    }
    return { km, status: 'PETA' };
  } catch (error) {
    log?.warn({ err: error }, 'Layanan peta tidak terjangkau; usulan memakai garis lurus');
    return { km, status: 'PETA_GAGAL' };
  }
}
