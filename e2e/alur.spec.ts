import { type Browser, expect, type Page, test } from '@playwright/test';

async function signIn(browser: Browser, username: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByLabel('Nama pengguna').fill(username);
  await page.getByLabel('Kata sandi').fill('siaga-demo-2026');
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(page.getByRole('navigation')).toBeVisible();
  return page;
}
const open = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();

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

    await posko.getByLabel('Urgensi').selectOption('KRITIS');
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
    await card.getByRole('button', { name: 'Berangkatkan' }).click();
    await expect(gudang.locator(`[data-shipment="${shipmentId}"]`)).toContainText('Di jalan');
  });

  await test.step('posko menerima dengan selisih dan wajib menjelaskannya', async () => {
    await open(posko, 'Pengiriman');
    await posko.reload();
    const card = posko.locator(`[data-shipment="${shipmentId}"]`);
    const input = card.getByLabel('Selimut (lembar)');
    const sent = Number(await input.getAttribute('max'));
    await input.fill(String(sent - 1));
    await card.getByLabel('Nama penerima').fill('Penerima Uji');
    await card.getByRole('button', { name: 'Konfirmasi diterima' }).click();
    await expect(card.getByText('Jelaskan selisih barang di catatan')).toBeVisible();
    await card.getByLabel('Catatan').fill('Satu basah');
    await card.getByRole('button', { name: 'Konfirmasi diterima' }).click();
    await expect(card).toContainText('selisih 1');
  });

  await test.step('jejak audit utuh', async () => {
    await open(koordinator, 'Audit');
    await expect(koordinator.getByText('Terima dengan selisih')).toBeVisible({ timeout: 40_000 });
    await koordinator.getByRole('button', { name: 'Periksa keutuhan' }).click();
    await expect(koordinator.getByText('Utuh:')).toBeVisible();
  });
});
