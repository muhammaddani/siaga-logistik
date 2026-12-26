import { crc32, deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { open, signIn } from './helpers.ts';

/** PNG polos 32×32 berwarna, sebagai pengganti foto kamera. Warna berbeda, foto berbeda. */
function photo(name: string, [r, g, b]: [number, number, number]) {
  const size = 32;
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bit, RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([r, g, b]).flat())]);
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return { name, mimeType: 'image/png', buffer };
}
const loaded = (image: Element) => (image as HTMLImageElement).naturalWidth > 0;

test('bantuan berjalan dari permintaan tanpa sinyal sampai serah terima dengan selisih', async ({
  browser,
}) => {
  const posko = await signIn(browser, 'posko.anggrek');

  await test.step('posko meminta selimut saat tidak ada sinyal, lalu aplikasi dimuat ulang', async () => {
    await open(posko, 'Permintaan');
    await expect(posko.getByRole('heading', { name: /Posko Contoh Anggrek/ })).toHaveCount(1);
    await posko.evaluate(() => navigator.serviceWorker.ready);
    // Beri waktu data tersimpan ke perangkat.
    await posko.waitForTimeout(1500);
    await posko.context().setOffline(true);

    await posko.getByRole('combobox', { name: /^Urgensi/ }).selectOption('KRITIS');
    await posko.getByLabel('Nama barang').selectOption({ label: 'Selimut (lembar)' });
    await posko.getByLabel('Jumlah', { exact: true }).fill('40');
    await posko.getByRole('button', { name: 'Kirim permintaan' }).click();
    await expect(posko.getByText('Tersimpan di perangkat')).toBeVisible();

    await posko.reload();
    await expect(posko.getByText('1 catatan menunggu dikirim')).toBeVisible();
    await expect(posko.getByRole('heading', { name: /Posko Contoh Anggrek/ })).toHaveCount(1);
  });

  await test.step('sinyal kembali dan permintaan terkirim sekali', async () => {
    await posko.context().setOffline(false);
    await expect(posko.getByText('menunggu dikirim')).toBeHidden({ timeout: 20_000 });
    await expect(posko.getByRole('heading', { name: /Posko Contoh Anggrek/ })).toHaveCount(2);
  });

  const koordinator = await signIn(browser, 'koordinator');
  await test.step('koordinator menyetujui usulan', async () => {
    await open(koordinator, 'Alokasi');
    await expect(koordinator.getByText('Stok gudang tidak cukup')).toBeVisible();
    await koordinator.getByRole('button', { name: 'Setujui dan kunci stok' }).click();
    await expect(koordinator.getByText('Alokasi disetujui')).toBeVisible();
  });

  // Ambil pengiriman selimut untuk posko ini dari gudang Padang.
  const gudang = await signIn(browser, 'gudang.padang');
  let shipmentId = '';
  await test.step('gudang memberangkatkan', async () => {
    await open(gudang, 'Pengiriman');
    const card = gudang
      .getByRole('article')
      .filter({ hasText: 'Posko Contoh Anggrek' })
      .filter({ hasText: 'Selimut' });
    shipmentId = (await card.getAttribute('data-shipment')) ?? '';
    await card.getByLabel('Nama sopir').fill('Sopir Uji');
    await card.getByLabel('Kendaraan').fill('BA 0000 XX');
    await card
      .locator('input[type=file]')
      .setInputFiles(photo('dimuat-ke-truk.png', [60, 90, 160]));
    await expect(card.getByAltText('Foto bukti 1 yang akan dikirim')).toBeVisible();
    await card.getByRole('button', { name: 'Berangkatkan' }).click();
    const sent = gudang.locator(`[data-shipment="${shipmentId}"]`);
    await expect(sent).toContainText('Di jalan');
    await expect(sent.getByAltText(/^Foto berangkat 1 dari Petugas Gudang Padang/)).toBeVisible();
  });

  await test.step('posko menerima dengan selisih dan wajib menjelaskannya', async () => {
    await open(posko, 'Pengiriman');
    await posko.reload();
    const card = posko.locator(`[data-shipment="${shipmentId}"]`);
    const input = card.getByLabel('Selimut (lembar)');
    const sent = Number(await input.getAttribute('max'));
    await input.fill(String(sent - 1));
    await card.getByLabel('Nama penerima').fill('Penerima Uji');
    await card.locator('input[type=file]').setInputFiles(photo('barang-tiba.png', [200, 120, 40]));
    await expect(card.getByAltText('Foto bukti 1 yang akan dikirim')).toBeVisible();
    await card.getByRole('button', { name: 'Konfirmasi diterima' }).click();
    await expect(card.getByText('Jelaskan selisih barang di catatan')).toBeVisible();
    await card.getByLabel('Catatan').fill('Satu basah');
    await card.getByRole('button', { name: 'Konfirmasi diterima' }).click();
    await expect(card).toContainText('selisih 1');
    // Penolakan pertama tidak mengirim foto: hanya ada satu foto tersimpan.
    await expect(card.getByAltText(/^Foto tiba \d dari/)).toHaveCount(1);
    // Foto gudang saat berangkat juga terlihat oleh posko.
    await expect(card.getByAltText(/^Foto berangkat \d dari/)).toHaveCount(1);

    await card.getByRole('link', { name: 'Surat jalan' }).click();
    await expect(posko.getByRole('heading', { name: 'Berita Acara Serah Terima' })).toBeVisible();
    await expect(posko.getByText('Penerima Uji')).toBeVisible();
    await expect(posko.getByRole('heading', { name: 'Lampiran: foto bukti' })).toBeVisible();
    await expect(posko.getByRole('heading', { name: 'Saat berangkat dari gudang' })).toBeVisible();
    await expect(posko.getByRole('heading', { name: 'Saat tiba di posko' })).toBeVisible();
    await expect
      .poll(() => posko.getByAltText(/^Foto tiba 1 pengiriman/).evaluate(loaded))
      .toBe(true);
  });

  await test.step('foto susulan saat tidak ada sinyal terkirim setelah sinyal kembali', async () => {
    await open(posko, 'Pengiriman');
    const card = posko.locator(`[data-shipment="${shipmentId}"]`);
    await posko.context().setOffline(true);
    await card.getByText('Tambah foto saat tiba').click();
    await card
      .locator('input[type=file]')
      .setInputFiles(photo('surat-jalan-bertanda-tangan.png', [240, 240, 230]));
    await card.getByRole('button', { name: 'Kirim foto' }).click();
    await expect(card.getByText('Tersimpan di perangkat')).toBeVisible();
    await posko.context().setOffline(false);
    await expect(card.getByAltText(/^Foto tiba \d dari/)).toHaveCount(2, { timeout: 30_000 });
  });

  await test.step('jejak audit utuh', async () => {
    await open(koordinator, 'Audit');
    await expect(koordinator.getByText('Terima dengan selisih')).toBeVisible({ timeout: 40_000 });
    await koordinator.getByRole('button', { name: 'Periksa keutuhan' }).click();
    await expect(koordinator.getByText('Utuh:')).toBeVisible();
  });
});
