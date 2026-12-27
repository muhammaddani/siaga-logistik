import type { ImportResult, Item, Location, StockRow } from '@siaga/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { first } from '../src/lib/db.ts';
import { type Client, startTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let admin: Client;
let koordinator: Client;
let gudang: Client;

beforeAll(async () => {
  t = await startTestApp();
  admin = await t.login('admin');
  koordinator = await t.login('koordinator');
  gudang = await t.login('gudang.padang');
});
afterAll(() => t.close());

const run = async (client: Client, kind: string, rows: object[], check = false) => {
  const response = await client.post(`/import/${kind}`, { check, rows });
  return { status: response.statusCode, body: response.json<ImportResult>() };
};
const posko = (name: string) => ({
  type: 'POSKO',
  name,
  address: 'Jl. Uji',
  lat: -0.9,
  lng: 100.4,
  population: 100,
  vulnerable: 10,
});

describe('impor lokasi', () => {
  it('memeriksa tanpa menyimpan, lalu menyimpan semua baris sekaligus', async () => {
    const rows = [posko('Posko Impor 1'), { ...posko('Gudang Impor 1'), type: 'GUDANG' }];
    const checked = await run(koordinator, 'lokasi', rows, true);
    expect(checked.body).toEqual({ saved: false, count: 2, errors: [] });
    const before = await first<{ n: number }>(t.pool, 'SELECT count(*)::int AS n FROM locations');

    const saved = await run(koordinator, 'lokasi', rows);
    expect(saved.body).toEqual({ saved: true, count: 2, errors: [] });
    const after = (await koordinator.get('/locations')).json<Location[]>();
    expect(after).toHaveLength((before?.n ?? 0) + 2);
    expect(after.find((l) => l.name === 'Gudang Impor 1')?.type).toBe('GUDANG');
  });

  it('satu baris salah membatalkan semuanya, dengan nomor baris seperti di Excel', async () => {
    const { body } = await run(koordinator, 'lokasi', [
      posko('Posko Baik'),
      { ...posko('Posko Contoh Melati') },
      { ...posko('Posko Ganda') },
      { ...posko('posko ganda') },
      { ...posko('Posko Rentan'), vulnerable: 500 },
      { ...posko('Posko Koordinat'), lat: 'satu' },
    ]);
    expect(body.saved).toBe(false);
    expect(body.errors).toEqual([
      { row: 3, message: 'Lokasi Posko Contoh Melati sudah ada di Data induk' },
      { row: 5, message: 'Nama lokasi sama dengan baris 4' },
      { row: 6, message: expect.stringContaining('rentan') },
      { row: 7, message: expect.stringContaining('lintang') },
    ]);
    const kept = await first(t.pool, `SELECT 1 FROM locations WHERE name = 'Posko Baik'`);
    expect(kept).toBeUndefined();
  });
});

describe('impor barang dan stok awal', () => {
  it('barang dengan kode batang, lalu stok awal per tanggal kedaluwarsa', async () => {
    const items = await run(koordinator, 'barang', [
      {
        sku: 'TENDA',
        name: 'Tenda keluarga',
        unit: 'unit',
        perPersonPerDay: null,
        tracksExpiry: false,
        barcodes: ['2000000000107'],
      },
      { sku: 'SUSU', name: 'Susu bayi', unit: 'kaleng', perPersonPerDay: 0.1, tracksExpiry: true },
    ]);
    expect(items.body).toMatchObject({ saved: true, count: 2 });
    const tenda = (await gudang.get('/items')).json<Item[]>().find((i) => i.sku === 'TENDA');
    expect(tenda?.barcodes).toEqual(['2000000000107']);

    const stock = await run(koordinator, 'stok', [
      {
        location: 'gudang contoh padang',
        sku: 'TENDA',
        quantity: 40,
        expiresOn: null,
        source: 'Stok awal',
      },
      {
        location: 'Gudang Contoh Padang',
        sku: 'SUSU',
        quantity: 100,
        expiresOn: '2099-01-01',
        source: 'Stok awal',
      },
      {
        location: 'Gudang Contoh Padang',
        sku: 'SUSU',
        quantity: 50,
        expiresOn: '2099-06-01',
        source: 'Stok awal',
      },
    ]);
    expect(stock.body).toMatchObject({ saved: true, count: 3 });
    const rows = (await gudang.get('/stock')).json<StockRow[]>();
    const susuId = (await gudang.get('/items')).json<Item[]>().find((i) => i.sku === 'SUSU')?.id;
    const susu = rows.find((r) => r.itemId === susuId);
    expect(susu?.onHand).toBe(150);
    expect(susu?.batches).toHaveLength(2);
    const logged = await first<{ note: string }>(
      t.pool,
      `SELECT note FROM stock_movements WHERE note LIKE '%impor' ORDER BY id DESC LIMIT 1`,
    );
    expect(logged?.note).toBe('Stok awal · impor');
  });

  it('menolak kode batang ganda, barang tak dikenal, kedaluwarsa yang salah, dan lokasi tak ada', async () => {
    const items = await run(koordinator, 'barang', [
      {
        sku: 'A1',
        name: 'A',
        unit: 'x',
        perPersonPerDay: null,
        tracksExpiry: false,
        barcodes: ['2000000000015'],
      },
      { sku: 'TENDA', name: 'B', unit: 'x', perPersonPerDay: null, tracksExpiry: false },
    ]);
    expect(items.body.errors).toEqual([
      { row: 2, message: 'Kode batang 2000000000015 sudah dipakai untuk Beras' },
      { row: 3, message: 'Kode barang TENDA sudah ada' },
    ]);
    const stock = await run(koordinator, 'stok', [
      {
        location: 'Gudang Hilang',
        sku: 'BERAS',
        quantity: 1,
        expiresOn: '2099-01-01',
        source: 'x',
      },
      {
        location: 'Gudang Contoh Padang',
        sku: 'TIDAKADA',
        quantity: 1,
        expiresOn: null,
        source: 'x',
      },
      { location: 'Gudang Contoh Padang', sku: 'BERAS', quantity: 1, expiresOn: null, source: 'x' },
      {
        location: 'Gudang Contoh Padang',
        sku: 'SELIMUT',
        quantity: 1,
        expiresOn: '2099-01-01',
        source: 'x',
      },
      {
        location: 'Gudang Contoh Padang',
        sku: 'AIR',
        quantity: 1,
        expiresOn: '2000-01-01',
        source: 'x',
      },
    ]);
    expect(stock.body.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6]);
    expect(stock.body.saved).toBe(false);
  });
});

describe('impor pengguna', () => {
  it('admin mendapat kata sandi awal sekali, dan akun wajib mengganti sandi', async () => {
    const { body } = await run(admin, 'pengguna', [
      { username: 'Posko.Impor', name: 'Petugas Impor', role: 'POSKO', location: 'Posko Impor 1' },
      { username: 'koor.impor', name: 'Koordinator Impor', role: 'KOORDINATOR', location: null },
    ]);
    expect(body.saved).toBe(true);
    expect(body.passwords?.map((p) => p.username)).toEqual(['posko.impor', 'koor.impor']);
    const password = body.passwords?.[0]?.password ?? '';
    expect(password.length).toBeGreaterThanOrEqual(12);
    const client = await t.login('posko.impor', password);
    const me = (await client.get('/auth/me')).json();
    expect(me).toMatchObject({
      role: 'POSKO',
      locationName: 'Posko Impor 1',
      mustChangePassword: true,
    });
    // Kata sandi tidak ikut tersimpan di tabel idempotensi.
    const stored = await first(
      t.pool,
      `SELECT 1 FROM idempotency_keys WHERE response::text LIKE $1`,
      [`%${password}%`],
    );
    expect(stored).toBeUndefined();
  });

  it('lokasi wajib cocok dengan peran', async () => {
    const { body } = await run(admin, 'pengguna', [
      { username: 'g.salah', name: 'G', role: 'GUDANG', location: 'Posko Impor 1' },
      { username: 'p.kosong', name: 'P', role: 'POSKO', location: null },
      { username: 'a.lokasi', name: 'A', role: 'ADMIN', location: 'Posko Impor 1' },
      { username: 'admin', name: 'A', role: 'ADMIN', location: null },
    ]);
    expect(body.errors.map((e) => e.row)).toEqual([2, 3, 4, 5]);
  });

  it('hanya admin yang mengimpor pengguna; petugas lapangan tidak bisa mengimpor apa pun', async () => {
    const row = { username: 'x.y', name: 'X', role: 'ADMIN', location: null };
    expect((await run(koordinator, 'pengguna', [row])).status).toBe(403);
    expect((await run(gudang, 'lokasi', [posko('Posko Gudang')])).status).toBe(403);
  });
});
