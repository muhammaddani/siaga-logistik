import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  coverageDays,
  type DemandLine,
  distanceKm,
  planAllocation,
  priorityScore,
  type SupplyLine,
  shareProportionally,
  URGENCIES,
} from '../src/index.ts';

const padang = { lat: -0.9471, lng: 100.4172 };
const bukittinggi = { lat: -0.3055, lng: 100.3692 };

const demand = (over: Partial<DemandLine>): DemandLine => ({
  requestId: 1,
  poskoId: 1,
  itemId: 1,
  outstanding: 100,
  urgency: 'SEDANG',
  coverageDays: 1,
  vulnerableShare: 0,
  location: padang,
  ...over,
});
const supply = (over: Partial<SupplyLine>): SupplyLine => ({
  warehouseId: 1,
  itemId: 1,
  available: 100,
  location: padang,
  ...over,
});

describe('priorityScore', () => {
  it('memberi 100 untuk kondisi terburuk dan 5 untuk kondisi paling aman', () => {
    expect(priorityScore({ urgency: 'KRITIS', coverageDays: 0, vulnerableShare: 1 }).total).toBe(
      100,
    );
    expect(priorityScore({ urgency: 'RENDAH', coverageDays: 9, vulnerableShare: 0 }).total).toBe(5);
  });
});

describe('coverageDays', () => {
  it('menghitung hari ketahanan dan null bila tidak ada standar', () => {
    expect(coverageDays(300, 100, 1.5)).toBe(2);
    expect(coverageDays(300, 100, null)).toBeNull();
    expect(coverageDays(300, 0, 1.5)).toBeNull();
  });
});

describe('planAllocation', () => {
  it('memberi lebih banyak ke posko yang lebih kritis tanpa mengosongkan yang lain', () => {
    const plan = planAllocation(
      [
        demand({ requestId: 1, urgency: 'RENDAH', coverageDays: 3 }),
        demand({ requestId: 2, urgency: 'KRITIS', coverageDays: 0 }),
      ],
      [supply({ available: 100 })],
    );
    const qty = (requestId: number) => plan.find((l) => l.requestId === requestId)?.quantity ?? 0;
    expect(qty(2)).toBeGreaterThan(qty(1));
    expect(qty(1)).toBeGreaterThan(0);
    expect(qty(1) + qty(2)).toBe(100);
  });

  it('mengambil dari gudang terdekat dulu, lalu gudang berikutnya', () => {
    const plan = planAllocation(
      [demand({ outstanding: 150 })],
      [supply({ warehouseId: 9, location: bukittinggi }), supply({ warehouseId: 5 })],
    );
    expect(plan.map((l) => [l.warehouseId, l.quantity])).toEqual([
      [5, 100],
      [9, 50],
    ]);
  });

  it('tidak memakai jalan putus, dan bagiannya diambil dari gudang yang masih terjangkau', () => {
    const plan = planAllocation(
      [demand({ requestId: 1, poskoId: 1 }), demand({ requestId: 2, poskoId: 2, outstanding: 50 })],
      [
        supply({ warehouseId: 5, available: 100 }),
        supply({ warehouseId: 9, available: 50, location: bukittinggi }),
      ],
      [{ warehouseId: 5, poskoId: 1, blocked: true, roadKm: null }],
    );
    expect(plan.some((l) => l.warehouseId === 5 && l.poskoId === 1)).toBe(false);
    const fromNine = plan.filter((l) => l.poskoId === 1).reduce((sum, l) => sum + l.quantity, 0);
    expect(fromNine).toBe(50);
    // Posko 2 tetap dilayani gudang 5 yang dekat, dan stok gudang 5 tidak dibiarkan menganggur.
    expect(plan.find((l) => l.poskoId === 2)).toMatchObject({ warehouseId: 5, quantity: 50 });
  });

  it('jarak tempuh yang dicatat menggantikan garis lurus saat memilih gudang', () => {
    const plan = planAllocation(
      [demand({ outstanding: 100 })],
      [supply({ warehouseId: 5 }), supply({ warehouseId: 9, location: bukittinggi })],
      [{ warehouseId: 5, poskoId: 1, blocked: false, roadKm: 300 }],
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ warehouseId: 9, byRoad: false });
    const detour = planAllocation(
      [demand({ outstanding: 150 })],
      [supply({ warehouseId: 5 }), supply({ warehouseId: 9, location: bukittinggi })],
      [{ warehouseId: 5, poskoId: 1, blocked: false, roadKm: 300 }],
    );
    expect(detour.find((l) => l.warehouseId === 5)).toMatchObject({
      distanceKm: 300,
      byRoad: true,
    });
  });

  it('jarak Padang–Bukittinggi masuk akal', () => {
    expect(distanceKm(padang, bukittinggi)).toBeGreaterThan(70);
    expect(distanceKm(padang, bukittinggi)).toBeLessThan(73);
  });
});

describe('sifat yang harus selalu berlaku', () => {
  const point = fc.record({
    lat: fc.double({ min: -3, max: 1, noNaN: true }),
    lng: fc.double({ min: 98, max: 102, noNaN: true }),
  });
  const demands = fc.uniqueArray(
    fc.record({
      requestId: fc.integer({ min: 1, max: 8 }),
      poskoId: fc.integer({ min: 1, max: 4 }),
      itemId: fc.integer({ min: 1, max: 3 }),
      outstanding: fc.integer({ min: 0, max: 5000 }),
      urgency: fc.constantFrom(...URGENCIES),
      coverageDays: fc.option(fc.double({ min: 0, max: 10, noNaN: true })),
      vulnerableShare: fc.double({ min: 0, max: 1, noNaN: true }),
      location: point,
    }),
    { selector: (d) => `${d.requestId}:${d.itemId}`, maxLength: 20 },
  );
  const supplies = fc.uniqueArray(
    fc.record({
      warehouseId: fc.integer({ min: 1, max: 5 }),
      itemId: fc.integer({ min: 1, max: 3 }),
      available: fc.integer({ min: 0, max: 8000 }),
      location: point,
    }),
    { selector: (s) => `${s.warehouseId}:${s.itemId}`, maxLength: 12 },
  );
  const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((t, r) => t + pick(r), 0);

  it('tidak melebihi stok atau permintaan, dan tidak menyisakan stok yang masih dibutuhkan', () => {
    fc.assert(
      fc.property(demands, supplies, (ds, ss) => {
        const plan = planAllocation(ds, ss);
        expect(plan.every((l) => Number.isInteger(l.quantity) && l.quantity > 0)).toBe(true);
        for (const s of ss) {
          const used = plan.filter((l) => l.warehouseId === s.warehouseId && l.itemId === s.itemId);
          expect(sum(used, (l) => l.quantity)).toBeLessThanOrEqual(s.available);
        }
        for (const d of ds) {
          const got = plan.filter((l) => l.requestId === d.requestId && l.itemId === d.itemId);
          expect(sum(got, (l) => l.quantity)).toBeLessThanOrEqual(d.outstanding);
        }
        for (const itemId of [1, 2, 3]) {
          const wanted = sum(
            ds.filter((d) => d.itemId === itemId),
            (d) => d.outstanding,
          );
          const available = sum(
            ss.filter((s) => s.itemId === itemId),
            (s) => s.available,
          );
          const planned = sum(
            plan.filter((l) => l.itemId === itemId),
            (l) => l.quantity,
          );
          expect(planned).toBe(Math.min(wanted, available));
        }
      }),
      { numRuns: 500 },
    );
  });

  it('dengan jalan putus: tidak pernah lewat jalan putus, baris tetap unik, stok terjangkau habis', () => {
    const routes = fc.array(
      fc.record({
        warehouseId: fc.integer({ min: 1, max: 5 }),
        poskoId: fc.integer({ min: 1, max: 4 }),
        blocked: fc.boolean(),
        roadKm: fc.option(fc.double({ min: 1, max: 500, noNaN: true })),
      }),
      { maxLength: 10 },
    );
    fc.assert(
      fc.property(demands, supplies, routes, (ds, ss, rs) => {
        // Satu aturan per rute, seperti di database.
        const rules = [...new Map(rs.map((r) => [`${r.warehouseId}:${r.poskoId}`, r])).values()];
        const blocked = new Set(
          rules.filter((r) => r.blocked).map((r) => `${r.warehouseId}:${r.poskoId}`),
        );
        const plan = planAllocation(ds, ss, rules);
        expect(plan.some((l) => blocked.has(`${l.warehouseId}:${l.poskoId}`))).toBe(false);
        const keys = plan.map((l) => `${l.requestId}:${l.warehouseId}:${l.itemId}`);
        expect(new Set(keys).size).toBe(keys.length);
        for (const s of ss) {
          const used = plan.filter((l) => l.warehouseId === s.warehouseId && l.itemId === s.itemId);
          expect(sum(used, (l) => l.quantity)).toBeLessThanOrEqual(s.available);
        }
        for (const d of ds) {
          const got = plan.filter((l) => l.requestId === d.requestId && l.itemId === d.itemId);
          const total = sum(got, (l) => l.quantity);
          expect(total).toBeLessThanOrEqual(d.outstanding);
          // Masih kurang hanya bila semua gudang yang terjangkau sudah habis untuk barang ini.
          if (total < d.outstanding) {
            for (const s of ss.filter((x) => x.itemId === d.itemId)) {
              if (blocked.has(`${s.warehouseId}:${d.poskoId}`)) continue;
              const used = plan.filter(
                (l) => l.warehouseId === s.warehouseId && l.itemId === s.itemId,
              );
              expect(sum(used, (l) => l.quantity)).toBe(s.available);
            }
          }
        }
      }),
    );
  });

  it('pembagian proporsional selalu berhenti dan habis terbagi', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100_000 }),
        fc.array(fc.tuple(fc.integer({ min: 1, max: 9999 }), fc.integer({ min: 1, max: 9999 })), {
          maxLength: 30,
        }),
        (total, rows) => {
          const caps = rows.map((r) => r[0]);
          const result = shareProportionally(
            total,
            caps,
            rows.map((r) => r[1]),
          );
          expect(sum(result, (r) => r)).toBe(
            Math.min(
              total,
              sum(caps, (c) => c),
            ),
          );
          result.forEach((r, i) => {
            expect(r).toBeLessThanOrEqual(caps[i] ?? 0);
          });
        },
      ),
    );
  });
});
