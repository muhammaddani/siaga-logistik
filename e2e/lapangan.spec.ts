import { expect, test } from '@playwright/test';
import { open, signIn } from './helpers.ts';

test('gudang memilih barang dengan kode batang, juga tanpa kamera', async ({ browser }) => {
  const gudang = await signIn(browser, 'gudang.padang');
  await open(gudang, 'Stok');
  const form = gudang.locator('form', { has: gudang.getByLabel('Asal bantuan') });

  await form.getByRole('button', { name: 'Pindai kode batang' }).click();
  const dialog = gudang.getByRole('dialog', { name: 'Pindai kode batang' });
  // Browser uji tidak punya kamera: dialog menjelaskannya dan tetap menerima kode yang diketik.
  // Pesannya tergantung browser: izin ditolak, atau tidak ada kamera sama sekali.
  await expect(dialog.getByRole('alert')).toContainText(/ketik kodenya/i);
  await dialog.getByLabel('Atau ketik kode').fill('1234567');
  await dialog.getByRole('button', { name: 'Pakai kode ini' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Kode 1234567 belum terdaftar');

  await dialog.getByLabel('Atau ketik kode').fill('2000000000039');
  await dialog.getByRole('button', { name: 'Pakai kode ini' }).click();
  await expect(dialog).toBeHidden();
  await expect(form.getByLabel('Nama barang').first()).toHaveValue(/\d+/);
  await expect(form.getByLabel('Nama barang').first().locator('option:checked')).toHaveText(
    'Mi instan (bungkus)',
  );
  await expect(form.getByText('Mi instan ditambahkan')).toBeVisible();
});

test('koordinator menandai jalan putus, dan admin mencocokkan kode penutup audit', async ({
  browser,
}) => {
  const koordinator = await signIn(browser, 'koordinator');
  await open(koordinator, 'Alokasi');
  const roads = koordinator.locator('section', {
    has: koordinator.getByRole('heading', { name: 'Kondisi jalan' }),
  });
  await roads.getByLabel('Dari gudang').selectOption({ label: 'Gudang Contoh Padang' });
  await roads.getByLabel('Ke posko').selectOption({ label: 'Posko Contoh Melati' });
  await roads.getByLabel('Catatan').fill('Jembatan putus, sumber BPBD');
  await roads.getByRole('button', { name: 'Simpan kondisi jalan' }).click();
  const row = roads.getByRole('row', { name: /Gudang Contoh Padang → Posko Contoh Melati/ });
  await expect(row).toContainText('Putus');
  await row.getByRole('button', { name: /sudah normal/ }).click();
  await expect(roads.getByText('Belum ada jalan yang ditandai')).toBeVisible();

  const admin = await signIn(browser, 'admin');
  await expect(admin.getByRole('heading', { name: 'Ruang penyimpanan server' })).toBeVisible();
  await open(admin, 'Audit');
  await admin.getByRole('button', { name: 'Periksa keutuhan' }).click();
  const seal = await admin.locator('.seal code').textContent();
  expect(seal).toMatch(/^\d+-[0-9a-f]{4}( [0-9a-f]{4}){3}$/);
  await admin.getByLabel('Kode penutup').fill(seal ?? '');
  await admin.getByRole('button', { name: 'Cocokkan' }).click();
  await expect(admin.getByText(/^Cocok\./)).toBeVisible();
});

test('koordinator mengimpor lokasi dari CSV Excel, setelah memperbaiki baris yang salah', async ({
  browser,
}) => {
  const koordinator = await signIn(browser, 'koordinator');
  await open(koordinator, 'Data induk');
  const card = koordinator.locator('section', {
    has: koordinator.getByRole('heading', { name: 'Impor dari Excel' }),
  });
  const header = 'jenis;nama;alamat;lintang;bujur;pengungsi;rentan';
  const file = (rows: string[]) => ({
    name: 'lokasi.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`﻿${[header, ...rows].join('\r\n')}\r\n`),
  });

  await card
    .getByLabel('Berkas CSV')
    .setInputFiles(
      file([
        'POSKO;Posko Impor E2E;Jl. Uji;-0,95;100,35;1.200;300',
        'POSKO;Posko Contoh Melati;Jl. X;-0,9;100,4;10;1',
      ]),
    );
  await expect(card.getByRole('alert')).toContainText(
    'Baris 3: Lokasi Posko Contoh Melati sudah ada',
  );

  await card
    .getByLabel('Berkas CSV')
    .setInputFiles(file(['POSKO;Posko Impor E2E;Jl. Uji;-0,95;100,35;1.200;300']));
  await expect(card.getByText('1 baris dari lokasi.csv siap disimpan')).toBeVisible();
  await card.getByRole('button', { name: 'Simpan 1 baris' }).click();
  await expect(card.getByText('1 baris tersimpan')).toBeVisible();
  await expect(koordinator.getByRole('row', { name: /Posko Impor E2E/ }).first()).toBeVisible();
});
