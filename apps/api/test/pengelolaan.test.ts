import { randomUUID } from 'node:crypto';
import type { Location, Plan, ReportSummary, Shipment, StockRow } from '@siaga/shared';
import { APPROVE_BATCH } from '@siaga/shared/allocation';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { first } from '../src/lib/db.ts';
import { balance, type Client, idOf, startTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let admin: Client;
let koordinator: Client;
let gudang: Client;
let posko: Client;
let padang: number;
let melati: number;
let today: string;

beforeAll(async () => {
  t = await startTestApp();
  admin = await t.login('admin');
  koordinator = await t.login('koordinator');
  gudang = await t.login('gudang.padang');
  posko = await t.login('posko.melati');
  padang = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
  melati = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
  today = await day(0);
});
afterAll(() => t.close());

const day = async (offset: number): Promise<string> => {
  const row = await first<{ date: string }>(
    t.pool,
    `SELECT to_char(CURRENT_DATE + $1::int, 'YYYY-MM-DD') AS date`,
    [offset],
  );
  return row?.date ?? '';
};
const newItem = async (name = 'Uji') =>
  (
    await koordinator.post('/items', {
      sku: `T-${randomUUID().slice(0, 8)}`,
      name,
      unit: 'buah',
      perPersonPerDay: null,
      tracksExpiry: true,
    })
  ).json().id as number;
const receive = (itemId: number, expiresOn: string | null, quantity: number) =>
  gudang.post('/stock/receipts', {
    locationId: padang,
    source: 'Donatur uji',
    lines: [{ itemId, expiresOn, quantity }],
  });
const request = async (itemId: number, quantity: number): Promise<number> =>
  (
    await posko.post('/requests', {
      poskoId: melati,
      urgency: 'KRITIS',
      lines: [{ itemId, quantity }],
    })
  ).json().id;
const approve = async (requestId: number, itemId: number, quantity: number) =>
  koordinator.post('/allocation/approve', {
    lines: [{ requestId, warehouseId: padang, itemId, quantity }],
  });
const shipmentOf = async (id: number) =>
  (await koordinator.get('/shipments')).json<Shipment[]>().find((s) => s.id === id);
/** Majukan waktu untuk satu tumpukan tanpa mengubah jam server. */
const expire = async (itemId: number, from: string) => {
  const past = await day(-1);
  for (const table of ['stock_balances', 'shipment_lines']) {
    await t.pool.query(
      `UPDATE ${table} SET expires_on = $3 WHERE item_id = $1 AND expires_on = $2`,
      [itemId, from, past],
    );
  }
  return past;
};

describe('kedaluwarsa', () => {
  it('menolak barang tanpa tanggal, atau yang masa pakainya sudah habis', async () => {
    const itemId = await newItem();
    expect((await receive(itemId, null, 5)).statusCode).toBe(422);
    expect((await receive(itemId, today, 5)).statusCode).toBe(422);
    expect((await receive(itemId, '2026-02-30', 5)).statusCode).toBe(400);
    expect((await receive(itemId, await day(1), 5)).statusCode).toBe(200);
  });

  it('mengirim dan membagikan yang lebih dulu kedaluwarsa', async () => {
    const itemId = await newItem();
    const [soon, later] = [await day(10), await day(90)];
    await receive(itemId, later, 50);
    await receive(itemId, soon, 30);
    const id: number = (await approve(await request(itemId, 40), itemId, 40)).json().shipmentIds[0];
    expect((await shipmentOf(id))?.lines).toEqual([
      { itemId, expiresOn: soon, quantity: 30, received: null },
      { itemId, expiresOn: later, quantity: 10, received: null },
    ]);

    await gudang.post(`/shipments/${id}/dispatch`, { driverName: 'A', vehicle: 'B' });
    const lines = [
      { itemId, expiresOn: soon, received: 30 },
      { itemId, expiresOn: later, received: 10 },
    ];
    const partial = { receiverName: 'C', lines: lines.slice(0, 1) };
    expect((await posko.post(`/shipments/${id}/receive`, partial)).statusCode).toBe(422);
    const full = { receiverName: 'C', lines };
    expect((await posko.post(`/shipments/${id}/receive`, full)).statusCode).toBe(200);

    await posko.post('/stock/distributions', {
      locationId: melati,
      lines: [{ itemId, quantity: 35 }],
    });
    const row = (await posko.get('/stock')).json<StockRow[]>().find((s) => s.itemId === itemId);
    expect(row?.batches).toEqual([{ expiresOn: later, onHand: 5, reserved: 0 }]);
  });

  it('barang kedaluwarsa tidak diusulkan, tidak bisa dialokasikan, dan bisa dimusnahkan', async () => {
    const itemId = await newItem();
    const date = await day(5);
    await receive(itemId, date, 20);
    const past = await expire(itemId, date);
    const requestId = await request(itemId, 20);

    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    expect(plan.lines.some((l) => l.itemId === itemId)).toBe(false);
    expect(plan.unmet).toContainEqual({ itemId, quantity: 20 });
    expect((await approve(requestId, itemId, 1)).statusCode).toBe(409);
    const row = (await gudang.get('/stock')).json<StockRow[]>().find((s) => s.itemId === itemId);
    expect(row).toMatchObject({ onHand: 20, usable: 0 });

    const dispose = (quantity: number) =>
      gudang.post('/stock/disposals', {
        locationId: padang,
        itemId,
        expiresOn: past,
        quantity,
        reason: 'Kedaluwarsa',
      });
    expect((await dispose(21)).statusCode).toBe(422);
    expect((await dispose(20)).statusCode).toBe(200);
    expect((await balance(t.pool, padang, itemId)).onHand).toBe(0);
  });

  it('pengiriman yang isinya keburu kedaluwarsa tidak bisa berangkat', async () => {
    const itemId = await newItem();
    const date = await day(3);
    await receive(itemId, date, 5);
    const id: number = (await approve(await request(itemId, 5), itemId, 5)).json().shipmentIds[0];
    await expire(itemId, date);
    const body = { driverName: 'A', vehicle: 'B' };
    expect((await gudang.post(`/shipments/${id}/dispatch`, body)).statusCode).toBe(409);
    expect((await koordinator.post(`/shipments/${id}/cancel`)).statusCode).toBe(200);
  });
});

describe('lokasi dan barang', () => {
  it('posko hanya bisa ditutup setelah bersih, dan setelahnya tidak menerima kegiatan', async () => {
    const created = await koordinator.post('/locations', {
      type: 'POSKO',
      name: 'Posko Uji Tutup',
      address: 'X',
      lat: 0,
      lng: 100,
      population: 10,
      vulnerable: 1,
    });
    const id: number = created.json().id;
    const itemId = await newItem();
    const ask = () =>
      koordinator.post('/requests', {
        poskoId: id,
        urgency: 'RENDAH',
        lines: [{ itemId, quantity: 1 }],
      });
    const close = () =>
      koordinator.post(`/locations/${id}`, {
        name: 'Posko Uji Tutup',
        address: 'X',
        lat: 0,
        lng: 100,
        active: false,
      });
    const requestId: number = (await ask()).json().id;
    expect((await close()).statusCode).toBe(409);
    await koordinator.post(`/requests/${requestId}/cancel`);
    expect((await close()).statusCode).toBe(200);
    expect((await ask()).statusCode).toBe(422);
    const all = (await koordinator.get('/locations')).json<Location[]>();
    expect(all.find((l) => l.id === id)?.active).toBe(false);
  });

  it('satuan barang tidak bisa diganti setelah dipakai, tetapi namanya bisa', async () => {
    const itemId = await newItem();
    await receive(itemId, await day(30), 1);
    const item = {
      sku: `U-${randomUUID().slice(0, 8)}`,
      name: 'Nama baru',
      unit: 'buah',
      perPersonPerDay: 2,
      tracksExpiry: true,
    };
    expect((await koordinator.post(`/items/${itemId}`, item)).statusCode).toBe(200);
    const changed = await koordinator.post(`/items/${itemId}`, { ...item, unit: 'dus' });
    expect(changed.statusCode).toBe(409);
  });
});

describe('akun', () => {
  it('membatasi tebakan kata sandi per akun tanpa mengunci rekan satu jaringan', async () => {
    const guess = () =>
      t.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username: 'Gudang.Agam', password: 'salah' },
      });
    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await guess()).statusCode);
    expect(codes).toEqual([...Array(10).fill(401), 429]);
    await expect(t.login('gudang.agam')).rejects.toThrow();
    await expect(t.login('posko.anggrek')).resolves.toBeDefined();
  });

  it('tetap membatasi tebakan bila penyerang berganti-ganti alamat', async () => {
    const created = await admin.post('/users', {
      username: 'uji.kunci',
      name: 'Uji Kunci',
      password: 'awal-rahasia-1',
      role: 'KOORDINATOR',
      locationId: null,
    });
    expect(created.statusCode).toBe(201);
    const attempt = (n: number, password: string) =>
      t.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress: `10.9.${Math.floor(n / 200)}.${(n % 200) + 1}`,
        payload: { username: 'uji.kunci', password },
      });
    const wrong = await Promise.all(Array.from({ length: 30 }, (_, n) => attempt(n, 'salah')));
    expect(wrong.map((r) => r.statusCode)).toEqual(Array(30).fill(401));
    // Dari alamat baru dan dengan kata sandi yang benar pun tetap ditahan.
    expect((await attempt(99, 'awal-rahasia-1')).statusCode).toBe(429);
    expect((await attempt(98, 'salah')).json().message).toBe(
      'Terlalu banyak percobaan. Coba lagi sebentar.',
    );
    await expect(t.login('posko.anggrek')).resolves.toBeDefined();
  });

  it('satu perangkat yang berulah tidak menghabiskan jatah rekan satu jaringan', async () => {
    const noisy = await t.login('posko.anggrek');
    const codes = await Promise.all(Array.from({ length: 601 }, () => noisy.get('/auth/me')));
    const limited = codes.filter((r) => r.statusCode === 429).length;
    expect(limited).toBe(1);
    expect(codes.filter((r) => r.statusCode === 200)).toHaveLength(600);
    // Rekan dari alamat yang sama (semua permintaan tes datang dari 127.0.0.1) tetap dilayani.
    expect((await koordinator.get('/auth/me')).statusCode).toBe(200);
  });

  it('kata sandi buatan admin wajib diganti sebelum bekerja', async () => {
    const id = await idOf(t.pool, 'users', 'Petugas Posko Kenanga');
    const old = await t.login('posko.kenanga');
    const temporary = 'sementara-12345';
    expect((await admin.post(`/users/${id}/password`, { password: temporary })).statusCode).toBe(
      200,
    );
    expect((await old.get('/auth/me')).statusCode).toBe(401);

    const fresh = await t.login('posko.kenanga', temporary);
    expect((await fresh.get('/auth/me')).json()).toMatchObject({ mustChangePassword: true });
    expect((await fresh.get('/stock')).statusCode).toBe(403);
    const change = (newPassword: string) =>
      fresh.post('/auth/password', { currentPassword: temporary, newPassword });
    expect((await change(temporary)).statusCode).toBe(422);
    expect((await change('milik-sendiri-1')).statusCode).toBe(200);
    const own = await t.login('posko.kenanga', 'milik-sendiri-1');
    expect((await own.get('/stock')).statusCode).toBe(200);
  });
});

describe('laporan', () => {
  it('ringkasan cocok dengan kejadian yang dicatat', async () => {
    const itemId = await newItem();
    const date = await day(40);
    await receive(itemId, date, 100);
    const id: number = (await approve(await request(itemId, 60), itemId, 60)).json().shipmentIds[0];
    await gudang.post(`/shipments/${id}/dispatch`, { driverName: 'A', vehicle: 'B' });
    await posko.post(`/shipments/${id}/receive`, {
      receiverName: 'C',
      note: 'Lima pecah',
      lines: [{ itemId, expiresOn: date, received: 55 }],
    });
    await posko.post('/stock/distributions', {
      locationId: melati,
      lines: [{ itemId, quantity: 20 }],
    });
    const report = (
      await koordinator.get(`/reports/summary?from=${today}&to=${today}`)
    ).json<ReportSummary>();
    expect(report.items.find((i) => i.itemId === itemId)).toEqual({
      itemId,
      received: 100,
      dispatched: 60,
      delivered: 55,
      distributed: 20,
      disposed: 0,
      adjusted: 0,
      lostInTransit: 5,
    });
    expect(report.medianHours.dispatchToDelivery).toBeGreaterThanOrEqual(0);
    const reversed = await koordinator.get('/reports/summary?from=2026-02-01&to=2026-01-01');
    expect(reversed.statusCode).toBe(400);
  });

  it('CSV aman dibuka di Excel dan hanya berisi lokasi petugas', async () => {
    const itemId = await newItem('=HYPERLINK("http://jahat")');
    await receive(itemId, await day(9), 3);
    const url = `/reports/pergerakan-stok.csv?from=${today}&to=${today}`;
    const mine = await gudang.get(url);
    expect(mine.headers['content-type']).toContain('text/csv');
    expect(mine.body.startsWith('\uFEFFID;Waktu;')).toBe(true);
    expect(mine.body).toContain(`"'=HYPERLINK(""http://jahat"")"`);
    expect(mine.body).not.toContain('Posko Contoh');
    expect((await posko.get(url)).body).not.toContain('Gudang Contoh');
    expect((await posko.get(url.replace('pergerakan-stok', 'pengiriman'))).statusCode).toBe(200);
  });
});

describe('matriks hak akses', () => {
  const CENTRAL = ['admin', 'koordinator'];
  const EVERYONE = [...CENTRAL, 'gudang.padang', 'posko.melati'];
  // Setiap rute harus tercantum di sini. Rute baru tanpa keputusan hak akses menggagalkan tes.
  const MATRIX: Record<string, string[]> = {
    'GET /auth/me': EVERYONE,
    'POST /auth/password': EVERYONE,
    'GET /locations': EVERYONE,
    'POST /locations': CENTRAL,
    'POST /locations/{id}': CENTRAL,
    'POST /locations/{id}/population': [...CENTRAL, 'posko.melati'],
    'GET /items': EVERYONE,
    'POST /items': CENTRAL,
    'POST /items/{id}': CENTRAL,
    'POST /import/{kind}': CENTRAL,
    'GET /users': ['admin'],
    'POST /users': ['admin'],
    'POST /users/{id}/active': ['admin'],
    'POST /users/{id}/password': ['admin'],
    'POST /users/{id}/phone': ['admin'],
    'GET /stock': EVERYONE,
    'GET /stock/movements': EVERYONE,
    'POST /stock/receipts': [...CENTRAL, 'gudang.padang'],
    'POST /stock/distributions': ['posko.melati'],
    'POST /stock/adjustments': EVERYONE,
    'POST /stock/disposals': EVERYONE,
    'GET /requests': [...CENTRAL, 'posko.melati'],
    'POST /requests': [...CENTRAL, 'posko.melati'],
    'POST /requests/{id}/cancel': [...CENTRAL, 'posko.melati'],
    'GET /allocation/plan': CENTRAL,
    'POST /allocation/approve': CENTRAL,
    'GET /routes': CENTRAL,
    'POST /routes': CENTRAL,
    'POST /routes/clear': CENTRAL,
    'GET /shipments': EVERYONE,
    'POST /shipments/{id}/dispatch': [...CENTRAL, 'gudang.padang'],
    'POST /shipments/{id}/receive': [...CENTRAL, 'posko.melati'],
    'POST /shipments/{id}/cancel': CENTRAL,
    // Semua peran; gudang hanya tahap berangkat dan posko hanya tahap tiba (diuji di foto.test.ts).
    'POST /shipments/{id}/photos': EVERYONE,
    'GET /photos/{id}': EVERYONE,
    'GET /push/key': EVERYONE,
    'POST /push/subscriptions': EVERYONE,
    'POST /push/subscriptions/remove': EVERYONE,
    'POST /push/test': EVERYONE,
    'GET /push/phone': EVERYONE,
    'POST /push/phone': EVERYONE,
    'GET /reports/summary': CENTRAL,
    'GET /reports/pergerakan-stok.csv': EVERYONE,
    'GET /reports/pengiriman.csv': EVERYONE,
    'GET /audit': CENTRAL,
    'GET /audit/verify': CENTRAL,
    'POST /audit/seal-check': CENTRAL,
    'GET /system/storage': ['admin'],
  };
  const PUBLIC = ['POST /auth/login', 'POST /auth/logout'];

  it('mencakup semua rute dan ditegakkan untuk setiap peran', async () => {
    const doc = (await t.app.inject({ url: '/api/openapi.json' })).json();
    const routes = Object.entries<object>(doc.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m.toUpperCase()} ${path.replace('/api', '')}`),
    );
    expect(routes.sort()).toEqual([...Object.keys(MATRIX), ...PUBLIC].sort());

    for (const username of EVERYONE) {
      const client = { admin, koordinator, 'gudang.padang': gudang, 'posko.melati': posko }[
        username
      ];
      for (const [route, allowed] of Object.entries(MATRIX)) {
        const [method, path = ''] = route.split(' ');
        if (method !== 'GET' || allowed.includes(username)) continue;
        const period = path.startsWith('/reports') ? `?from=${today}&to=${today}` : '';
        const response = await client?.get(path + period);
        expect([username, route, response?.statusCode]).toEqual([username, route, 403]);
      }
    }
  });

  it('perintah tulis ditolak untuk peran yang tidak berhak', async () => {
    const line = [{ itemId: 1, quantity: 1 }];
    const place = { name: 'x', address: 'x', lat: 0, lng: 0 };
    const item = { sku: 'XX', name: 'x', unit: 'x', perPersonPerDay: null, tracksExpiry: false };
    const bodies: Record<string, object | undefined> = {
      'POST /locations': { type: 'POSKO', population: 0, vulnerable: 0, ...place },
      'POST /locations/{id}': { ...place, active: true },
      'POST /locations/{id}/population': { population: 1, vulnerable: 0 },
      'POST /items': item,
      'POST /items/{id}': item,
      'POST /users': {
        username: 'xxx',
        name: 'x',
        password: 'x'.repeat(12),
        role: 'ADMIN',
        locationId: null,
      },
      'POST /users/{id}/active': { active: false },
      'POST /users/{id}/password': { password: 'x'.repeat(12) },
      'POST /stock/receipts': { locationId: padang, source: 'x', lines: line },
      'POST /stock/distributions': { locationId: melati, lines: line },
      'POST /requests': { poskoId: melati, urgency: 'RENDAH', lines: line },
      'POST /allocation/approve': {
        lines: [{ requestId: 1, warehouseId: padang, itemId: 1, quantity: 1 }],
      },
      'POST /routes': {
        warehouseId: padang,
        poskoId: melati,
        blocked: true,
        roadKm: null,
        note: 'x',
      },
      'POST /routes/clear': { warehouseId: padang, poskoId: melati },
      'POST /audit/seal-check': { seal: '1-0000000000000000' },
      'POST /import/{kind}': { rows: [{}] },
      'POST /users/{id}/phone': { phone: null },
      'POST /shipments/{id}/dispatch': { driverName: 'x', vehicle: 'x' },
      'POST /shipments/{id}/receive': {
        receiverName: 'x',
        lines: [{ itemId: 1, expiresOn: null, received: 1 }],
      },
    };
    for (const [route, allowed] of Object.entries(MATRIX)) {
      const [method, path = ''] = route.split(' ');
      if (method !== 'POST') continue;
      for (const username of EVERYONE.filter((u) => !allowed.includes(u))) {
        const client = { admin, koordinator, 'gudang.padang': gudang, 'posko.melati': posko }[
          username
        ];
        const response = await client?.post(
          path.replace('{id}', '1').replace('{kind}', 'lokasi'),
          bodies[route],
        );
        expect([username, route, response?.statusCode]).toEqual([username, route, 403]);
      }
    }
  });
});

describe('validasi', () => {
  it('pesan kesalahan berbahasa Indonesia dan batas satu persetujuan alokasi', async () => {
    const lines = Array.from({ length: APPROVE_BATCH + 1 }, (_, i) => ({
      requestId: i + 1,
      warehouseId: padang,
      itemId: 1,
      quantity: 1,
    }));
    const response = await koordinator.post('/allocation/approve', { lines });
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toMatch(/^lines: Terlalu besar/);
  });
});
