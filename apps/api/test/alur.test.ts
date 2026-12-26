import { randomUUID } from 'node:crypto';
import type { AidRequest, Plan, Shipment } from '@siaga/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { first } from '../src/lib/db.ts';
import { balance, type Client, idOf, startTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let koordinator: Client;
let gudang: Client;
let posko: Client;
let padang: number;
let melati: number;
let air: number;
let selimut: number;

beforeAll(async () => {
  t = await startTestApp();
  koordinator = await t.login('koordinator');
  gudang = await t.login('gudang.padang');
  posko = await t.login('posko.melati');
  padang = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
  melati = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
  air = await idOf(t.pool, 'items', 'Air minum');
  selimut = await idOf(t.pool, 'items', 'Selimut');
});
afterAll(() => t.close());

const newItem = async (quantity: number) => {
  const sku = `T-${randomUUID().slice(0, 8)}`;
  const created = await koordinator.post('/items', {
    sku,
    name: sku,
    unit: 'buah',
    perPersonPerDay: null,
    tracksExpiry: false,
  });
  const itemId: number = created.json().id;
  if (quantity > 0) {
    await gudang.post('/stock/receipts', {
      locationId: padang,
      source: 'Donatur uji',
      lines: [{ itemId, quantity }],
    });
  }
  return itemId;
};
const newRequest = async (itemId: number, quantity: number): Promise<number> =>
  (
    await posko.post('/requests', {
      poskoId: melati,
      urgency: 'KRITIS',
      lines: [{ itemId, quantity }],
    })
  ).json().id;
const approve = (requestId: number, itemId: number, quantity: number, key?: string) =>
  koordinator.post(
    '/allocation/approve',
    { lines: [{ requestId, warehouseId: padang, itemId, quantity }] },
    key,
  );
const requestOf = async (id: number) =>
  (await posko.get('/requests')).json<AidRequest[]>().find((r) => r.id === id);

describe('usulan alokasi', () => {
  it('tidak melebihi stok dan melaporkan kebutuhan yang belum terpenuhi', async () => {
    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    const planned = plan.lines.filter((l) => l.itemId === air).reduce((s, l) => s + l.quantity, 0);
    expect(planned).toBe(3300);
    expect(plan.unmet.find((u) => u.itemId === air)?.quantity).toBe(2800 + 1900 - 3300);
  });

  it('bisa langsung disetujui apa adanya, lalu usulan berikutnya kosong untuk barang itu', async () => {
    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    const lines = plan.lines.map(({ requestId, warehouseId, itemId, quantity }) => ({
      requestId,
      warehouseId,
      itemId,
      quantity,
    }));
    expect((await koordinator.post('/allocation/approve', { lines })).statusCode).toBe(201);
    const next = (await koordinator.get('/allocation/plan')).json<Plan>();
    expect(next.lines).toEqual([]);
  });
});

describe('perjalanan barang', () => {
  it('dari gudang sampai posko, dan kekurangan kembali menjadi sisa kebutuhan', async () => {
    const itemId = await newItem(100);
    const requestId = await newRequest(itemId, 80);
    const approved = await approve(requestId, itemId, 80);
    const shipmentId: number = approved.json().shipmentIds[0];
    expect(await balance(t.pool, padang, itemId)).toEqual({ onHand: 100, reserved: 80 });

    const early = await posko.post(`/shipments/${shipmentId}/receive`, {
      receiverName: 'Uji',
      lines: [{ itemId, expiresOn: null, received: 80 }],
    });
    expect(early.statusCode).toBe(409);

    const dispatch = { driverName: 'Sopir Uji', vehicle: 'BA 0000 XX' };
    expect((await gudang.post(`/shipments/${shipmentId}/dispatch`, dispatch)).statusCode).toBe(200);
    expect(await balance(t.pool, padang, itemId)).toEqual({ onHand: 20, reserved: 0 });

    const receive = (received: number, note: string) =>
      posko.post(`/shipments/${shipmentId}/receive`, {
        receiverName: 'Uji',
        note,
        lines: [{ itemId, expiresOn: null, received }],
      });
    expect((await receive(81, 'x')).statusCode).toBe(422);
    expect((await receive(70, '')).statusCode).toBe(422);
    expect((await receive(70, '10 rusak di jalan')).statusCode).toBe(200);
    expect(await balance(t.pool, melati, itemId)).toEqual({ onHand: 70, reserved: 0 });

    expect(await requestOf(requestId)).toMatchObject({
      status: 'TERBUKA',
      lines: [{ requested: 80, inProgress: 0, received: 70 }],
    });

    const second: number = (await approve(requestId, itemId, 10)).json().shipmentIds[0];
    await gudang.post(`/shipments/${second}/dispatch`, dispatch);
    await posko.post(`/shipments/${second}/receive`, {
      receiverName: 'Uji',
      lines: [{ itemId, expiresOn: null, received: 10 }],
    });
    expect((await requestOf(requestId))?.status).toBe('TERPENUHI');
  });

  it('pembatalan melepaskan stok yang dikunci', async () => {
    const itemId = await newItem(10);
    const requestId = await newRequest(itemId, 10);
    const id: number = (await approve(requestId, itemId, 10)).json().shipmentIds[0];
    expect((await posko.post(`/requests/${requestId}/cancel`)).statusCode).toBe(409);
    expect((await koordinator.post(`/shipments/${id}/cancel`)).statusCode).toBe(200);
    expect(await balance(t.pool, padang, itemId)).toEqual({ onHand: 10, reserved: 0 });
    expect((await posko.post(`/requests/${requestId}/cancel`)).statusCode).toBe(200);
  });

  it('orang yang memberangkatkan tidak bisa menyatakan barang diterima', async () => {
    const itemId = await newItem(5);
    const id: number = (await approve(await newRequest(itemId, 5), itemId, 5)).json()
      .shipmentIds[0];
    await koordinator.post(`/shipments/${id}/dispatch`, { driverName: 'A', vehicle: 'B' });
    const response = await koordinator.post(`/shipments/${id}/receive`, {
      receiverName: 'A',
      lines: [{ itemId, expiresOn: null, received: 5 }],
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('perebutan data', () => {
  it('stok yang sama tidak bisa dijanjikan dua kali walau disetujui bersamaan', async () => {
    const itemId = await newItem(100);
    const requests = await Promise.all(Array.from({ length: 8 }, () => newRequest(itemId, 30)));
    const codes = (await Promise.all(requests.map((id) => approve(id, itemId, 30)))).map(
      (r) => r.statusCode,
    );
    expect(codes.filter((c) => c === 201)).toHaveLength(3);
    expect(codes.filter((c) => c === 409)).toHaveLength(5);
    expect(await balance(t.pool, padang, itemId)).toEqual({ onHand: 100, reserved: 90 });
  });

  it('satu kebutuhan tidak bisa dipenuhi dua kali walau disetujui bersamaan', async () => {
    const itemId = await newItem(100);
    const requestId = await newRequest(itemId, 30);
    const codes = (
      await Promise.all(Array.from({ length: 5 }, () => approve(requestId, itemId, 30)))
    ).map((r) => r.statusCode);
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(await balance(t.pool, padang, itemId)).toEqual({ onHand: 100, reserved: 30 });
  });

  it('kiriman ulang dengan kunci sama hanya dicatat sekali, termasuk bila bersamaan', async () => {
    const itemId = await newItem(0);
    const key = randomUUID();
    const body = { locationId: padang, source: 'Donatur', lines: [{ itemId, quantity: 7 }] };
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => gudang.post('/stock/receipts', body, key)),
    );
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200]);
    expect((await balance(t.pool, padang, itemId)).onHand).toBe(7);

    const reused = await gudang.post('/stock/receipts', { ...body, source: 'Lain' }, key);
    expect(reused.statusCode).toBe(409);
  });

  it('kunci dari perintah yang gagal boleh dipakai lagi', async () => {
    const itemId = await newItem(0);
    const requestId = await newRequest(itemId, 5);
    const key = randomUUID();
    expect((await approve(requestId, itemId, 5, key)).statusCode).toBe(409);
    await gudang.post('/stock/receipts', {
      locationId: padang,
      source: 'Donatur',
      lines: [{ itemId, quantity: 5 }],
    });
    expect((await approve(requestId, itemId, 5, key)).statusCode).toBe(201);
  });
});

describe('hak akses', () => {
  it('petugas hanya melihat dan mengubah lokasinya sendiri', async () => {
    const stock = (await posko.get('/stock')).json<{ locationId: number }[]>();
    expect(new Set(stock.map((s) => s.locationId))).toEqual(new Set([melati]));
    const shipments = (await posko.get('/shipments')).json<Shipment[]>();
    expect(shipments.every((s) => s.poskoId === melati)).toBe(true);

    const agam = await idOf(t.pool, 'locations', 'Gudang Contoh Agam');
    const body = { source: 'X', lines: [{ itemId: air, quantity: 1 }] };
    expect((await gudang.post('/stock/receipts', { locationId: agam, ...body })).statusCode).toBe(
      403,
    );
    expect((await posko.post('/stock/receipts', { locationId: melati, ...body })).statusCode).toBe(
      403,
    );
    expect((await gudang.get('/requests')).statusCode).toBe(403);
    expect((await posko.get('/allocation/plan')).statusCode).toBe(403);
    expect((await koordinator.get('/users')).statusCode).toBe(403);
  });

  it('menolak tanpa sesi, origin asing, dan tanpa Idempotency-Key', async () => {
    expect((await t.app.inject({ url: '/api/stock' })).statusCode).toBe(401);
    const foreign = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { origin: 'https://jahat.example' },
      payload: { username: 'admin', password: 'x' },
    });
    expect(foreign.statusCode).toBe(403);
    expect((await posko.post('/requests/1/cancel', undefined, 'bukan-uuid')).statusCode).toBe(422);
  });

  it('menonaktifkan akun langsung mencabut sesinya', async () => {
    const admin = await t.login('admin');
    const anggrek = await t.login('posko.anggrek');
    const id = await idOf(t.pool, 'users', 'Petugas Posko Anggrek');
    expect((await admin.post(`/users/${id}/active`, { active: false })).statusCode).toBe(200);
    expect((await anggrek.get('/auth/me')).statusCode).toBe(401);
  });
});

describe('stok', () => {
  it('posko tidak bisa membagikan lebih dari yang ada', async () => {
    const response = await posko.post('/stock/distributions', {
      locationId: melati,
      lines: [{ itemId: air, quantity: 999_999 }],
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().message).toContain('tidak cukup');
  });

  it('penyesuaian mencatat selisih, bukan menimpa riwayat', async () => {
    const itemId = await newItem(50);
    const response = await gudang.post('/stock/adjustments', {
      locationId: padang,
      itemId,
      expiresOn: null,
      countedQuantity: 46,
      reason: 'Empat rusak',
    });
    expect(response.statusCode).toBe(200);
    const movement = (await gudang.get('/stock/movements')).json()[0];
    expect(movement).toMatchObject({ itemId, kind: 'PENYESUAIAN', quantity: -4 });
  });
});

describe('integritas', () => {
  beforeEach(async () => {
    await posko.post('/requests', {
      poskoId: melati,
      urgency: 'SEDANG',
      lines: [{ itemId: selimut, quantity: 1 }],
    });
  });

  it('saldo selalu sama dengan jumlah seluruh pergerakan', async () => {
    const drift = await t.pool.query(
      `SELECT * FROM stock_balances b FULL JOIN
         (SELECT location_id, item_id, expires_on, sum(quantity) AS total
          FROM stock_movements GROUP BY 1, 2, 3) m USING (location_id, item_id, expires_on)
       WHERE coalesce(b.on_hand, 0) <> coalesce(m.total, 0)`,
    );
    expect(drift.rows).toEqual([]);
  });

  it('log audit tidak bisa diubah, dan perubahan paksa ketahuan', async () => {
    await expect(t.pool.query(`UPDATE audit_log SET action = 'X'`)).rejects.toThrow('hanya boleh');
    await expect(t.pool.query('DELETE FROM stock_movements')).rejects.toThrow('hanya boleh');
    expect((await koordinator.get('/audit/verify')).json()).toMatchObject({ valid: true });

    const target = await first<{ id: number }>(t.pool, 'SELECT min(id) AS id FROM audit_log');
    await t.pool.query('ALTER TABLE audit_log DISABLE TRIGGER USER');
    await t.pool.query(`UPDATE audit_log SET detail = '{"diubah":true}' WHERE id = $1`, [
      target?.id,
    ]);
    await t.pool.query('ALTER TABLE audit_log ENABLE TRIGGER USER');
    expect((await koordinator.get('/audit/verify')).json()).toMatchObject({
      valid: false,
      brokenAt: target?.id,
    });
  });

  it('dokumen OpenAPI bisa dibuat', async () => {
    const doc = (await t.app.inject({ url: '/api/openapi.json' })).json();
    expect(Object.keys(doc.paths)).toContain('/api/allocation/plan');
  });
});
