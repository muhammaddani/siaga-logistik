/**
 * Perencana alokasi bantuan.
 *
 * Fungsi murni tanpa I/O: masukan yang sama selalu menghasilkan rencana yang sama, sehingga
 * keputusan bisa diuji, dijelaskan, dan diulang. Hasilnya hanya usulan; koordinator yang memutuskan.
 */

export const URGENCIES = ['RENDAH', 'SEDANG', 'KRITIS'] as const;
export type Urgency = (typeof URGENCIES)[number];

/**
 * Baris alokasi terbanyak dalam satu persetujuan. Menjaga satu transaksi tetap singkat;
 * usulan yang lebih panjang disetujui bertahap oleh aplikasi web.
 */
export const APPROVE_BATCH = 500;

/** Target ketahanan stok. Posko dengan stok di atas ini tidak mendapat poin kekurangan. */
export const TARGET_COVERAGE_DAYS = 3;

export interface Point {
  lat: number;
  lng: number;
}

export interface DemandLine {
  requestId: number;
  poskoId: number;
  itemId: number;
  outstanding: number;
  urgency: Urgency;
  /** Hari ketahanan stok termasuk kiriman di jalan; null bila barang tidak punya standar harian. */
  coverageDays: number | null;
  /** Porsi kelompok rentan (balita, ibu hamil, lansia, disabilitas), 0 sampai 1. */
  vulnerableShare: number;
  location: Point;
}

export interface SupplyLine {
  warehouseId: number;
  itemId: number;
  available: number;
  location: Point;
}

/** Kondisi jalan dari satu gudang ke satu posko yang ditandai koordinator. */
export interface RouteRule {
  warehouseId: number;
  poskoId: number;
  blocked: boolean;
  /** Jarak tempuh nyata; null berarti pakai garis lurus. */
  roadKm: number | null;
}

export interface PriorityScore {
  total: number;
  urgency: number;
  shortage: number;
  vulnerable: number;
}

export interface PlanLine {
  requestId: number;
  poskoId: number;
  warehouseId: number;
  itemId: number;
  quantity: number;
  distanceKm: number;
  /** true bila jaraknya jarak tempuh yang dicatat, bukan garis lurus. */
  byRoad: boolean;
  score: PriorityScore;
}

const URGENCY_POINTS: Record<Urgency, number> = { RENDAH: 5, SEDANG: 20, KRITIS: 40 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function coverageDays(
  stock: number,
  population: number,
  perPersonPerDay: number | null,
): number | null {
  if (perPersonPerDay === null || perPersonPerDay <= 0 || population <= 0) return null;
  return stock / (population * perPersonPerDay);
}

/** Skor 5–100: urgensi (maks 40), kekurangan stok (maks 40), kelompok rentan (maks 20). */
export function priorityScore(
  demand: Pick<DemandLine, 'urgency' | 'coverageDays' | 'vulnerableShare'>,
): PriorityScore {
  const urgency = URGENCY_POINTS[demand.urgency];
  // Barang tanpa standar harian (mis. tenda) memakai nilai tengah agar tidak diuntungkan/dirugikan.
  const shortage =
    demand.coverageDays === null
      ? 20
      : Math.round(40 * (1 - clamp(demand.coverageDays / TARGET_COVERAGE_DAYS, 0, 1)));
  const vulnerable = Math.round(20 * clamp(demand.vulnerableShare, 0, 1));
  return { total: urgency + shortage + vulnerable, urgency, shortage, vulnerable };
}

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Bagi `supply` secara proporsional terhadap bobot, tidak pernah melebihi `caps`.
 * Sisa dari penerima yang sudah penuh dibagikan lagi ke yang lain sampai habis.
 */
export function shareProportionally(supply: number, caps: number[], weights: number[]): number[] {
  const result = caps.map(() => 0);
  let remaining = Math.min(
    supply,
    caps.reduce((sum, cap) => sum + cap, 0),
  );

  while (remaining > 0) {
    const open = caps.flatMap((cap, index) => ((result[index] ?? 0) < cap ? [index] : []));
    const totalWeight = open.reduce((sum, index) => sum + (weights[index] ?? 0), 0);
    const pool = remaining;
    let given = 0;
    for (const index of open) {
      const room = (caps[index] ?? 0) - (result[index] ?? 0);
      // `pool - given` menjaga dari pembulatan floating point pada angka yang sangat besar.
      const share = Math.min(
        room,
        pool - given,
        Math.floor((pool * (weights[index] ?? 0)) / totalWeight),
      );
      result[index] = (result[index] ?? 0) + share;
      given += share;
    }
    remaining -= given;
    if (given === 0) {
      // Sisa lebih kecil dari jumlah penerima: satu unit per penerima, bobot terbesar lebih dulu.
      open.sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0) || a - b);
      for (const index of open) {
        if (remaining === 0) break;
        result[index] = (result[index] ?? 0) + 1;
        remaining -= 1;
      }
    }
  }
  return result;
}

/**
 * Jalan putus tidak pernah dipakai; jarak tempuh yang dicatat menggantikan garis lurus. Bagian
 * posko yang gudang terdekatnya tidak terjangkau diambil dari gudang lain yang masih terjangkau.
 */
export function planAllocation(
  demands: DemandLine[],
  supplies: SupplyLine[],
  routes: RouteRule[] = [],
): PlanLine[] {
  const plan: PlanLine[] = [];
  const rules = new Map(routes.map((r) => [`${r.warehouseId}:${r.poskoId}`, r]));
  const itemIds = [...new Set(demands.map((d) => d.itemId))].sort((a, b) => a - b);

  for (const itemId of itemIds) {
    const stock = supplies
      .filter((s) => s.itemId === itemId && s.available > 0)
      .map((s) => ({ ...s }));
    const ranked = demands
      .filter((d) => d.itemId === itemId && d.outstanding > 0)
      .map((demand) => ({ demand, score: priorityScore(demand) }))
      .sort((a, b) => b.score.total - a.score.total || a.demand.requestId - b.demand.requestId);

    const shares = shareProportionally(
      stock.reduce((sum, s) => sum + s.available, 0),
      ranked.map((r) => r.demand.outstanding),
      ranked.map((r) => r.demand.outstanding * r.score.total),
    );

    const given = ranked.map(() => 0);
    const take = (index: number, wanted: number) => {
      const entry = ranked[index];
      if (!entry) return;
      const { demand, score } = entry;
      let needed = wanted;
      const reachable = stock.flatMap((source) => {
        const rule = rules.get(`${source.warehouseId}:${demand.poskoId}`);
        if (rule?.blocked) return [];
        const distance = rule?.roadKm ?? distanceKm(source.location, demand.location);
        return [{ source, distance, byRoad: rule?.roadKm != null }];
      });
      reachable.sort(
        (a, b) => a.distance - b.distance || a.source.warehouseId - b.source.warehouseId,
      );
      for (const { source, distance, byRoad } of reachable) {
        const quantity = Math.min(needed, source.available);
        if (quantity === 0) continue;
        source.available -= quantity;
        needed -= quantity;
        given[index] = (given[index] ?? 0) + quantity;
        const same = plan.find(
          (l) =>
            l.requestId === demand.requestId &&
            l.warehouseId === source.warehouseId &&
            l.itemId === itemId,
        );
        if (same) {
          same.quantity += quantity;
          continue;
        }
        plan.push({
          requestId: demand.requestId,
          poskoId: demand.poskoId,
          warehouseId: source.warehouseId,
          itemId,
          quantity,
          distanceKm: Math.round(distance * 10) / 10,
          byRoad,
          score,
        });
      }
    };

    // Posko yang pilihan gudangnya paling sedikit (karena jalan putus) mengambil bagiannya lebih
    // dulu, agar gudang satu-satunya yang terjangkau tidak lebih dulu dihabiskan posko lain yang
    // masih punya pilihan. Tanpa jalan putus semua sama, sehingga urutannya tetap urutan prioritas.
    const options = ranked.map(
      ({ demand }) =>
        stock.filter((s) => !rules.get(`${s.warehouseId}:${demand.poskoId}`)?.blocked).length,
    );
    const order = ranked
      .map((_, index) => index)
      .sort((a, b) => (options[a] ?? 0) - (options[b] ?? 0) || a - b);
    for (const index of order) take(index, shares[index] ?? 0);
    // Bila ada jalan putus, sebagian bagian mungkin tidak terpenuhi padahal stok di gudang lain
    // masih ada. Putaran kedua membagikan sisa stok itu ke yang masih kurang, prioritas tertinggi
    // lebih dulu. Tanpa jalan putus putaran ini tidak mengubah apa pun.
    for (const [index, { demand }] of ranked.entries()) {
      take(index, demand.outstanding - (given[index] ?? 0));
    }
  }
  return plan;
}
