import { randomBytes } from 'node:crypto';
import type { Plan, Shipment } from '@siaga/shared';
import { MAX_PHOTO_BYTES, MAX_PHOTOS } from '@siaga/shared/limits';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { first } from '../src/lib/db.ts';
import { type Client, idOf, startTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let koordinator: Client;
let gudang: Client;
let posko: Client;
let tetangga: Client;
let shipment: Shipment;

/** Berkas yang dikenali sebagai JPEG: penanda awal yang benar, isi acak agar setiap foto unik. */
const jpeg = (size = 2048) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(size)]);

const shipmentOf = async (who: Client, id: number) =>
  (await who.get('/shipments')).json<Shipment[]>().find((s) => s.id === id);

beforeAll(async () => {
  t = await startTestApp();
  koordinator = await t.login('koordinator');
  gudang = await t.login('gudang.padang');
  posko = await t.login('posko.melati');
  tetangga = await t.login('posko.anggrek');
  const melati = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
  const padang = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');

  // Satu kiriman dari Gudang Padang ke Posko Melati yang sedang di jalan.
  const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
  const lines = plan.lines
    .filter((l) => l.poskoId === melati && l.warehouseId === padang)
    .map(({ requestId, warehouseId, itemId, quantity }) => ({
      requestId,
      warehouseId,
      itemId,
      quantity,
    }));
  expect((await koordinator.post('/allocation/approve', { lines })).statusCode).toBe(201);
  const prepared = (await gudang.get('/shipments'))
    .json<Shipment[]>()
    .find((s) => s.poskoId === melati && s.status === 'DISIAPKAN');
  if (!prepared) throw new Error('Kiriman uji tidak terbentuk');
  expect(
    (await gudang.post(`/shipments/${prepared.id}/dispatch`, { driverName: 'S', vehicle: 'V' }))
      .statusCode,
  ).toBe(200);
  shipment = prepared;
});
afterAll(() => t.close());

describe('foto bukti serah terima', () => {
  it('posko tujuan menambah foto, dan kiriman ulang tidak menggandakannya', async () => {
    const photo = jpeg();
    const key = crypto.randomUUID();
    const first1 = await posko.upload(`/shipments/${shipment.id}/photos`, photo, 'image/jpeg', key);
    expect(first1.statusCode).toBe(201);
    // Sinyal putus: kiriman yang sama diulang dengan kunci yang sama, lalu dengan kunci baru.
    const retry = await posko.upload(`/shipments/${shipment.id}/photos`, photo, 'image/jpeg', key);
    const again = await posko.upload(`/shipments/${shipment.id}/photos`, photo, 'image/jpeg');
    expect([retry.json().id, again.json().id]).toEqual([first1.json().id, first1.json().id]);

    const listed = await shipmentOf(posko, shipment.id);
    expect(listed?.photos).toHaveLength(1);
    expect(listed?.photos[0]).toMatchObject({ uploadedByName: 'Petugas Posko Melati' });
  });

  it('isi foto hanya untuk pusat, gudang asal, dan posko tujuan', async () => {
    const [photo] = (await shipmentOf(posko, shipment.id))?.photos ?? [];
    const url = `/photos/${photo?.id}`;
    for (const who of [posko, gudang, koordinator]) {
      const response = await who.get(url);
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toBe('image/jpeg');
      expect(response.headers['cache-control']).toBe('no-store');
    }
    expect((await tetangga.get(url)).statusCode).toBe(403);
    expect((await posko.get('/photos/999999')).statusCode).toBe(404);
  });

  it('menolak yang bukan foto, terlalu besar, atau dari lokasi lain', async () => {
    const url = `/shipments/${shipment.id}/photos`;
    const notImage = Buffer.from('<script>alert(1)</script>');
    expect((await posko.upload(url, notImage, 'image/jpeg')).statusCode).toBe(422);
    const asText = await posko.upload(url, jpeg(), 'text/plain');
    expect([asText.statusCode, asText.json().message]).toEqual([
      422,
      'Berkas harus berupa foto JPEG, PNG, atau WebP',
    ]);
    expect((await posko.upload(url, jpeg(), 'application/pdf')).statusCode).toBe(415);
    expect((await posko.upload(url, jpeg(MAX_PHOTO_BYTES), 'image/jpeg')).statusCode).toBe(413);
    expect((await tetangga.upload(url, jpeg(), 'image/jpeg')).statusCode).toBe(403);
    expect((await gudang.upload(url, jpeg(), 'image/jpeg')).statusCode).toBe(403);
  });

  it('tetap bisa ditambah setelah diterima, sampai batasnya', async () => {
    const received = await posko.post(`/shipments/${shipment.id}/receive`, {
      receiverName: 'Penerima',
      note: '',
      lines: shipment.lines.map((l) => ({
        itemId: l.itemId,
        expiresOn: l.expiresOn,
        received: l.quantity,
      })),
    });
    expect(received.statusCode).toBe(200);
    const url = `/shipments/${shipment.id}/photos`;
    for (let n = 1; n < MAX_PHOTOS; n++) {
      expect((await koordinator.upload(url, jpeg(), 'image/jpeg')).statusCode).toBe(201);
    }
    const over = await posko.upload(url, jpeg(), 'image/jpeg');
    expect(over.statusCode).toBe(409);
    expect(over.json().message).toBe(
      `Paling banyak ${MAX_PHOTOS} foto saat tiba untuk satu pengiriman`,
    );
    expect((await shipmentOf(koordinator, shipment.id))?.photos).toHaveLength(MAX_PHOTOS);
  });

  it('kiriman yang belum berangkat belum bisa diberi foto', async () => {
    const [line] = (await koordinator.get('/allocation/plan')).json<Plan>().lines;
    if (!line) throw new Error('Usulan alokasi kosong');
    const { requestId, warehouseId, itemId, quantity } = line;
    await koordinator.post('/allocation/approve', {
      lines: [{ requestId, warehouseId, itemId, quantity }],
    });
    const prepared = (await koordinator.get('/shipments'))
      .json<Shipment[]>()
      .find((s) => s.status === 'DISIAPKAN');
    if (!prepared) throw new Error('Tidak ada kiriman yang masih disiapkan');
    const response = await koordinator.upload(
      `/shipments/${prepared.id}/photos`,
      jpeg(),
      'image/jpeg',
    );
    expect(response.statusCode).toBe(409);
  });

  it('hash foto tercatat di audit, dan foto tidak bisa diubah atau dihapus', async () => {
    const audit = await first<{ count: number }>(
      t.pool,
      `SELECT count(*)::int AS count FROM audit_log a
       JOIN shipment_photos p ON p.sha256 = decode(a.detail->>'sha256', 'hex')
       WHERE a.action = 'TAMBAH_FOTO_BUKTI'`,
    );
    expect(audit?.count).toBe(MAX_PHOTOS);
    await expect(t.pool.query('DELETE FROM shipment_photos')).rejects.toThrow(
      /hanya boleh ditambah/,
    );
    await expect(t.pool.query(`UPDATE shipment_photos SET bytes = '\\xffd8ff'`)).rejects.toThrow(
      /hanya boleh ditambah/,
    );
    const verify = await koordinator.get('/audit/verify');
    expect(verify.json()).toMatchObject({ valid: true });
  });
});

describe('foto saat berangkat', () => {
  it('gudang asal memotret saat menyiapkan dan menyusul selama di jalan; posko dan gudang lain tidak bisa', async () => {
    const padangId = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
    const line = (await koordinator.get('/allocation/plan'))
      .json<Plan>()
      .lines.find((l) => l.warehouseId === padangId);
    if (!line) throw new Error('Tidak ada usulan dari Gudang Padang');
    const { requestId, warehouseId, itemId, quantity } = line;
    await koordinator.post('/allocation/approve', {
      lines: [{ requestId, warehouseId, itemId, quantity }],
    });
    const prepared = (await gudang.get('/shipments'))
      .json<Shipment[]>()
      .find((s) => s.status === 'DISIAPKAN' && s.requestId === requestId);
    if (!prepared) throw new Error('Kiriman uji tidak terbentuk');
    const url = `/shipments/${prepared.id}/photos?tahap=berangkat`;

    expect((await gudang.upload(url, jpeg(), 'image/jpeg')).statusCode).toBe(201);
    const agam = await t.login('gudang.agam');
    expect((await agam.upload(url, jpeg(), 'image/jpeg')).statusCode).toBe(403);
    const asPosko = await posko.upload(url, jpeg(), 'image/jpeg');
    expect([asPosko.statusCode, asPosko.json().message]).toEqual([
      403,
      'Foto saat berangkat diambil petugas gudang',
    ]);

    await gudang.post(`/shipments/${prepared.id}/dispatch`, { driverName: 'S', vehicle: 'V' });
    expect((await gudang.upload(url, jpeg(), 'image/jpeg')).statusCode).toBe(201);
    const photos = (await shipmentOf(koordinator, prepared.id))?.photos ?? [];
    expect(photos.map((p) => [p.stage, p.uploadedByName])).toEqual([
      ['BERANGKAT', 'Petugas Gudang Padang'],
      ['BERANGKAT', 'Petugas Gudang Padang'],
    ]);
  });

  it('batasnya dihitung per tahap, dan setelah diterima tidak bisa ditambah lagi', async () => {
    // Kiriman uji pertama sudah diterima dengan 5 foto saat tiba.
    const full = await shipmentOf(koordinator, shipment.id);
    expect(full?.photos.filter((p) => p.stage === 'TIBA')).toHaveLength(MAX_PHOTOS);
    const late = await gudang.upload(
      `/shipments/${shipment.id}/photos?tahap=berangkat`,
      jpeg(),
      'image/jpeg',
    );
    expect([late.statusCode, late.json().message]).toEqual([
      409,
      'Foto saat berangkat hanya bisa ditambahkan sebelum barang diterima',
    ]);
    const wrong = await gudang.upload(`/shipments/${shipment.id}/photos`, jpeg(), 'image/jpeg');
    expect([wrong.statusCode, wrong.json().message]).toEqual([
      403,
      'Foto saat tiba diambil petugas posko',
    ]);
    expect(
      (
        await koordinator.upload(
          `/shipments/${shipment.id}/photos?tahap=kemarin`,
          jpeg(),
          'image/jpeg',
        )
      ).statusCode,
    ).toBe(400);
  });
});
