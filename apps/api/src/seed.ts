import { hashPassword } from './lib/auth.ts';
import { first, insertId, type Pool, transaction } from './lib/db.ts';
import { changeStock } from './lib/stock.ts';

export const DEMO_PASSWORD = 'siaga-demo-2026';

/** Data fiktif. Nama posko dan jumlah pengungsi dikarang; tidak menggambarkan kejadian nyata. */
export async function seedDemo(pool: Pool): Promise<void> {
  if (await first(pool, 'SELECT 1 FROM users LIMIT 1')) {
    throw new Error('Database sudah berisi pengguna; data contoh hanya untuk database kosong.');
  }
  const hash = await hashPassword(DEMO_PASSWORD);

  await transaction(pool, async (tx) => {
    const location = (
      type: 'GUDANG' | 'POSKO',
      name: string,
      address: string,
      lat: number,
      lng: number,
      population = 0,
      vulnerable = 0,
    ) =>
      insertId(
        tx,
        `INSERT INTO locations (type, name, address, lat, lng, population, vulnerable)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [type, name, address, lat, lng, population, vulnerable],
      );
    const padang = await location(
      'GUDANG',
      'Gudang Contoh Padang',
      'Kota Padang',
      -0.9471,
      100.4172,
    );
    const agam = await location(
      'GUDANG',
      'Gudang Contoh Agam',
      'Kabupaten Agam',
      -0.3055,
      100.3692,
    );
    const posko = [
      await location('POSKO', 'Posko Contoh Melati', 'Kota Padang', -0.9205, 100.4662, 420, 160),
      await location(
        'POSKO',
        'Posko Contoh Anggrek',
        'Padang Pariaman',
        -0.6266,
        100.2207,
        180,
        40,
      ),
      await location('POSKO', 'Posko Contoh Kenanga', 'Kabupaten Agam', -0.391, 100.4, 260, 145),
    ] as const;

    const item = (sku: string, name: string, unit: string, need: number | null) =>
      insertId(
        tx,
        `INSERT INTO items (sku, name, unit, per_person_per_day) VALUES ($1, $2, $3, $4) RETURNING id`,
        [sku, name, unit, need],
      );
    const beras = await item('BERAS', 'Beras', 'kg', 0.4);
    const air = await item('AIR', 'Air minum', 'liter', 2.5);
    const mie = await item('MIE', 'Mi instan', 'bungkus', 1);
    const selimut = await item('SELIMUT', 'Selimut', 'lembar', null);

    const user = (username: string, name: string, role: string, locationId: number | null) =>
      insertId(
        tx,
        `INSERT INTO users (username, name, role, location_id, password_hash)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [username, name, role, locationId, hash],
      );
    await user('admin', 'Admin Contoh', 'ADMIN', null);
    const koordinator = await user('koordinator', 'Koordinator Contoh', 'KOORDINATOR', null);
    await user('gudang.padang', 'Petugas Gudang Padang', 'GUDANG', padang);
    await user('gudang.agam', 'Petugas Gudang Agam', 'GUDANG', agam);
    const petugas = [
      await user('posko.melati', 'Petugas Posko Melati', 'POSKO', posko[0]),
      await user('posko.anggrek', 'Petugas Posko Anggrek', 'POSKO', posko[1]),
      await user('posko.kenanga', 'Petugas Posko Kenanga', 'POSKO', posko[2]),
    ] as const;

    const stock = (locationId: number, lines: [itemId: number, quantity: number][]) =>
      changeStock(
        tx,
        lines.map(([itemId, onHand]) => ({ locationId, itemId, onHand, reserved: 0 })),
        { kind: 'PENERIMAAN', note: 'Stok awal data contoh', actorId: koordinator },
      );
    await stock(padang, [
      [beras, 600],
      [air, 2500],
      [mie, 900],
      [selimut, 150],
    ]);
    await stock(agam, [
      [beras, 250],
      [air, 800],
      [selimut, 60],
    ]);
    await stock(posko[0], [
      [beras, 60],
      [air, 300],
    ]);
    await stock(posko[1], [
      [beras, 200],
      [air, 900],
      [mie, 300],
    ]);
    await stock(posko[2], [[beras, 20]]);

    const request = async (
      index: 0 | 1 | 2,
      urgency: string,
      note: string,
      lines: [itemId: number, quantity: number][],
    ) => {
      const id = await insertId(
        tx,
        `INSERT INTO requests (posko_id, urgency, note, created_by) VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [posko[index], urgency, note, petugas[index]],
      );
      for (const [itemId, quantity] of lines) {
        await tx.query(
          'INSERT INTO request_lines (request_id, item_id, quantity) VALUES ($1, $2, $3)',
          [id, itemId, quantity],
        );
      }
    };
    await request(0, 'KRITIS', 'Air bersih hampir habis', [
      [beras, 450],
      [air, 2800],
      [selimut, 120],
    ]);
    await request(1, 'RENDAH', 'Cadangan akhir pekan', [
      [beras, 200],
      [mie, 400],
    ]);
    await request(2, 'KRITIS', 'Banyak balita dan lansia', [
      [beras, 300],
      [air, 1900],
      [mie, 700],
      [selimut, 130],
    ]);
  });
}
