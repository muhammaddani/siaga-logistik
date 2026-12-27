import type { Item, Plan, RouteCondition, SealCheck, StorageStatus } from '@siaga/shared';
import { sealOf } from '@siaga/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { first } from '../src/lib/db.ts';
import { type Client, idOf, startTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let admin: Client;
let koordinator: Client;
let padang: Client;

beforeAll(async () => {
  t = await startTestApp();
  admin = await t.login('admin');
  koordinator = await t.login('koordinator');
  padang = await t.login('gudang.padang');
});
afterAll(() => t.close());

describe('kode batang barang', () => {
  const item = (barcodes: string[]) => ({
    sku: 'TERPAL',
    name: 'Terpal',
    unit: 'lembar',
    perPersonPerDay: null,
    tracksExpiry: false,
    barcodes,
  });
  const items = async () => (await padang.get('/items')).json<Item[]>();

  it('data contoh sudah punya kode, dan semua petugas bisa membacanya', async () => {
    const beras = (await items()).find((i) => i.sku === 'BERAS');
    expect(beras?.barcodes).toEqual(['2000000000015']);
  });

  it('menyimpan, mengganti, dan menolak kode milik barang lain', async () => {
    const created = await koordinator.post('/items', item(['2000000000053', '2000000000060']));
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: number }>().id;
    expect((await items()).find((i) => i.id === id)?.barcodes).toEqual([
      '2000000000053',
      '2000000000060',
    ]);

    const replaced = await koordinator.post(`/items/${id}`, item(['2000000000060', 'GDG-TRP-01']));
    expect(replaced.statusCode).toBe(200);
    expect((await items()).find((i) => i.id === id)?.barcodes).toEqual([
      '2000000000060',
      'GDG-TRP-01',
    ]);

    const stolen = await koordinator.post(`/items/${id}`, item(['2000000000015']));
    expect(stolen.statusCode).toBe(409);
    expect(stolen.json().message).toBe('Kode batang 2000000000015 sudah dipakai untuk Beras');
  });

  it('kode harus 3–64 karakter tanpa spasi, dan tidak boleh ganda', async () => {
    const spaced = await koordinator.post('/items', { ...item(['200 0']), sku: 'X1' });
    expect(spaced.statusCode).toBe(400);
    const twice = await koordinator.post('/items', { ...item(['ABC1', 'ABC1']), sku: 'X2' });
    expect(twice.statusCode).toBe(400);
  });

  it('barang lama tanpa kode tetap bisa diubah tanpa mengirim daftar kode', async () => {
    const selimut = (await items()).find((i) => i.sku === 'SELIMUT');
    if (!selimut) throw new Error('Selimut tidak ada');
    const { barcodes: _, id, ...rest } = selimut;
    const saved = await koordinator.post(`/items/${id}`, rest);
    expect(saved.statusCode).toBe(200);
    // Tanpa daftar kode berarti daftar kosong: kode lama dilepas.
    expect((await items()).find((i) => i.id === id)?.barcodes).toEqual([]);
  });
});

describe('kondisi jalan', () => {
  let padangId: number;
  let agamId: number;
  let melatiId: number;
  const plan = async () => (await koordinator.get('/allocation/plan')).json<Plan>();

  beforeAll(async () => {
    padangId = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
    agamId = await idOf(t.pool, 'locations', 'Gudang Contoh Agam');
    melatiId = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
  });

  it('usulan tidak mengambil lewat jalan putus, dan persetujuan lama ditolak', async () => {
    const before = await plan();
    const old = before.lines.find((l) => l.poskoId === melatiId && l.warehouseId === padangId);
    if (!old) throw new Error('Usulan contoh tidak memakai Padang → Melati');
    expect(old.byRoad).toBe(false);

    const marked = await koordinator.post('/routes', {
      warehouseId: padangId,
      poskoId: melatiId,
      blocked: true,
      roadKm: null,
      note: 'Jembatan putus',
    });
    expect(marked.statusCode).toBe(200);
    const after = await plan();
    expect(after.lines.some((l) => l.poskoId === melatiId && l.warehouseId === padangId)).toBe(
      false,
    );
    // Bagian Melati beralih ke gudang lain yang masih terjangkau.
    expect(after.lines.some((l) => l.poskoId === melatiId && l.warehouseId === agamId)).toBe(true);

    const stale = await koordinator.post('/allocation/approve', {
      lines: [
        {
          requestId: old.requestId,
          warehouseId: old.warehouseId,
          itemId: old.itemId,
          quantity: 1,
        },
      ],
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().message).toContain('ditandai putus');
  });

  it('jarak tempuh menggantikan garis lurus, dan tanda bisa dihapus', async () => {
    await koordinator.post('/routes', {
      warehouseId: padangId,
      poskoId: melatiId,
      blocked: false,
      roadKm: 3.5,
      note: 'Lewat jalan desa',
    });
    const routes = (await koordinator.get('/routes')).json<RouteCondition[]>();
    expect(routes).toEqual([
      expect.objectContaining({
        warehouseId: padangId,
        poskoId: melatiId,
        blocked: false,
        roadKm: 3.5,
        updatedByName: 'Koordinator Contoh',
      }),
    ]);
    const line = (await plan()).lines.find(
      (l) => l.poskoId === melatiId && l.warehouseId === padangId,
    );
    expect(line).toMatchObject({ distanceKm: 3.5, byRoad: true });

    const cleared = await koordinator.post('/routes/clear', {
      warehouseId: padangId,
      poskoId: melatiId,
    });
    expect(cleared.statusCode).toBe(200);
    expect((await koordinator.get('/routes')).json()).toEqual([]);
    const again = await koordinator.post('/routes/clear', {
      warehouseId: padangId,
      poskoId: melatiId,
    });
    expect(again.statusCode).toBe(404);
  });

  it('harus dari gudang ke posko, jalan bisa dilewati wajib berjarak, hanya pusat yang mengubah', async () => {
    const reversed = await koordinator.post('/routes', {
      warehouseId: melatiId,
      poskoId: padangId,
      blocked: true,
      roadKm: null,
      note: 'x',
    });
    expect(reversed.statusCode).toBe(422);
    const noDistance = await koordinator.post('/routes', {
      warehouseId: padangId,
      poskoId: melatiId,
      blocked: false,
      roadKm: null,
      note: 'x',
    });
    expect(noDistance.statusCode).toBe(400);
    const gudang = await padang.post('/routes', {
      warehouseId: padangId,
      poskoId: melatiId,
      blocked: true,
      roadKm: null,
      note: 'x',
    });
    expect(gudang.statusCode).toBe(403);
  });

  it('setiap perubahan tercatat di jejak audit', async () => {
    const logged = await first<{ count: number }>(
      t.pool,
      `SELECT count(*)::int AS count FROM audit_log WHERE action IN ('TANDAI_RUTE', 'HAPUS_TANDA_RUTE')`,
    );
    expect(logged?.count).toBe(3);
  });
});

describe('kode penutup jejak audit', () => {
  const check = async (seal: string) =>
    (await admin.post('/audit/seal-check', { seal })).json<SealCheck>();
  const head = async () => {
    const row = await first<{ id: number; hash: string }>(
      t.pool,
      'SELECT id, hash FROM audit_log ORDER BY id DESC LIMIT 1',
    );
    if (!row) throw new Error('Jejak audit kosong');
    return row;
  };

  it('pemeriksaan keutuhan memberi nomor catatan terakhir untuk kode penutup', async () => {
    const verified = (await admin.get('/audit/verify')).json();
    const last = await head();
    expect(verified).toMatchObject({ valid: true, headId: last.id, headHash: last.hash });
    expect(sealOf(last.id, last.hash)).toMatch(/^\d+-[0-9a-f]{4}( [0-9a-f]{4}){3}$/);
  });

  it('kode yang dicatat tetap cocok setelah ada catatan baru', async () => {
    const last = await head();
    const seal = sealOf(last.id, last.hash);
    await koordinator.post('/items', {
      sku: 'SABUN',
      name: 'Sabun',
      unit: 'batang',
      perPersonPerDay: null,
      tracksExpiry: false,
    });
    expect(await check(seal)).toMatchObject({ status: 'COCOK' });
    // Huruf besar, tanpa spasi, atau dengan tanda pagar tetap terbaca.
    expect(await check(`#${seal.replaceAll(' ', '').toUpperCase()}`)).toMatchObject({
      status: 'COCOK',
    });
  });

  it('ketahuan bila catatan akhir dipotong atau seluruh rantai ditulis ulang', async () => {
    const last = await head();
    expect(await check(`${last.id + 50}-${last.hash.slice(0, 16)}`)).toMatchObject({
      status: 'TIDAK_ADA',
    });
    const rewritten = `${last.id}-${'0'.repeat(16)}`;
    expect(await check(rewritten)).toMatchObject({ status: 'BERBEDA' });
    expect(await check('bukan kode')).toMatchObject({ status: 'TIDAK_TERBACA' });
    expect(await check(`${last.id}-abcd`)).toMatchObject({ status: 'TIDAK_TERBACA' });
  });

  it('hanya untuk admin dan koordinator', async () => {
    const last = await head();
    const response = await padang.post('/audit/seal-check', { seal: sealOf(last.id, last.hash) });
    expect(response.statusCode).toBe(403);
  });
});

describe('ruang penyimpanan', () => {
  it('admin melihat besar database, foto, dan sisa disk', async () => {
    const response = await admin.get('/system/storage');
    expect(response.statusCode).toBe(200);
    const status = response.json<StorageStatus>();
    expect(status.databaseBytes).toBeGreaterThan(0);
    expect(status.photoCount).toBe(0);
    expect(status.diskTotalBytes).toBeGreaterThan(0);
    expect(status.diskFreeBytes).toBeGreaterThan(0);
    expect(status.daysLeft).toBeNull();
    expect(['AMAN', 'PERHATIAN', 'GENTING']).toContain(status.level);
  });

  it('memperkirakan kapan penuh dari laju foto seminggu terakhir', async () => {
    const [line] = (await koordinator.get('/allocation/plan')).json<Plan>().lines;
    if (!line) throw new Error('Usulan contoh kosong');
    const approved = await koordinator.post('/allocation/approve', {
      lines: [
        {
          requestId: line.requestId,
          warehouseId: line.warehouseId,
          itemId: line.itemId,
          quantity: 1,
        },
      ],
    });
    const [shipmentId] = approved.json<{ shipmentIds: number[] }>().shipmentIds;
    const shipment = { id: shipmentId };
    const uploader = await idOf(t.pool, 'users', 'Petugas Gudang Padang');
    // 7 foto 1 MB dalam seminggu: laju 1 MB sehari.
    const MB = 1024 * 1024;
    for (let i = 0; i < 7; i++) {
      await t.pool.query(
        `INSERT INTO shipment_photos (shipment_id, stage, content_type, sha256, bytes, uploaded_by)
         VALUES ($1, $2, 'image/jpeg', sha256($3), $3, $4)`,
        [shipment.id, i < 4 ? 'BERANGKAT' : 'TIBA', Buffer.alloc(MB, i), uploader],
      );
    }
    const status = (await admin.get('/system/storage')).json<StorageStatus>();
    expect(status.photoCount).toBe(7);
    expect(status.photoBytes).toBe(7 * MB);
    expect(status.photoBytesPerDay).toBe(MB);
    expect(status.daysLeft).toBe(Math.floor((status.diskFreeBytes ?? 0) / MB));
  });

  it('hanya untuk admin', async () => {
    expect((await koordinator.get('/system/storage')).statusCode).toBe(403);
  });
});
