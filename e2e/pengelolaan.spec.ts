import { expect, test } from '@playwright/test';
import { open, signIn } from './helpers.ts';

test('admin mereset kata sandi, lalu pengguna wajib menggantinya', async ({ browser }) => {
  const admin = await signIn(browser, 'admin');
  await open(admin, 'Data induk');
  await admin.getByRole('button', { name: 'Reset sandi Petugas Posko Kenanga' }).click();
  await admin.getByLabel('Kata sandi sementara').fill('sementara-12345');
  await admin.getByRole('button', { name: 'Buat kata sandi baru' }).click();
  await expect(admin.getByText('Kata sandi diganti')).toBeVisible();

  const posko = await signIn(browser, 'posko.kenanga', { password: 'sementara-12345' });
  await expect(posko.getByRole('navigation').getByRole('link')).toHaveText(['Akun']);
  await posko.getByLabel('Kata sandi saat ini').fill('sementara-12345');
  await posko.getByLabel('Kata sandi baru').fill('milik-sendiri-1');
  await posko.getByRole('button', { name: 'Ganti kata sandi' }).click();
  await expect(posko.getByRole('navigation').getByRole('link', { name: 'Stok' })).toBeVisible();
});

test('gudang memusnahkan stok kedaluwarsa dan mencatat dua tanggal sekaligus', async ({
  browser,
}) => {
  const gudang = await signIn(browser, 'gudang.agam');
  await expect(gudang.getByText('80 bungkus Mi instan harus dipisahkan')).toBeVisible();
  await open(gudang, 'Stok');

  await gudang.getByText('Musnahkan barang rusak atau kedaluwarsa').click();
  const disposal = gudang.locator('details[open]');
  await disposal
    .getByRole('combobox', { name: /^Barang/ })
    .selectOption({ label: 'Mi instan (bungkus)' });
  await disposal.getByLabel('Tanggal kedaluwarsa').selectOption({ index: 1 });
  await disposal.getByLabel('Jumlah dimusnahkan').fill('80');
  await disposal.getByLabel('Alasan').fill('Kedaluwarsa');
  await disposal.getByRole('button', { name: 'Catat pemusnahan' }).click();
  await expect(gudang.getByText('Pemusnahan dicatat')).toBeVisible();
  await expect(gudang.getByRole('cell', { name: '−80' })).toBeVisible();

  await gudang.getByLabel('Asal bantuan').fill('Donatur Uji');
  const rows = gudang.locator('.line');
  await gudang.getByRole('button', { name: '+ Tambah barang' }).click();
  for (const [index, date, quantity] of [
    [0, '2099-01-01', '11'],
    [1, '2099-06-01', '22'],
  ] as const) {
    const row = rows.nth(index);
    await row.getByLabel('Nama barang').selectOption({ label: 'Mi instan (bungkus)' });
    await row.getByLabel('Jumlah').fill(quantity);
    await row.getByLabel('Kedaluwarsa').fill(date);
  }
  await gudang.getByRole('button', { name: 'Simpan bantuan masuk' }).click();
  await expect(gudang.getByText('Stok gudang bertambah')).toBeVisible();
  await expect(gudang.getByRole('cell', { name: '+22' })).toBeVisible();
});

test('koordinator melihat laporan dan mengunduh CSV', async ({ browser }) => {
  const koordinator = await signIn(browser, 'koordinator');
  await open(koordinator, 'Laporan');
  await expect(koordinator.getByRole('heading', { name: 'Arus barang' })).toBeVisible();
  const [file] = await Promise.all([
    koordinator.waitForEvent('download'),
    koordinator.getByRole('link', { name: 'Unduh pergerakan stok' }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/^pergerakan-stok-.*\.csv$/);
});
