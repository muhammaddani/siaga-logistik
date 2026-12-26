// Buat gambar layar untuk docs/panduan dari aplikasi yang berisi data contoh.
//
// Pemakaian: jalankan aplikasi, isi dengan `seed-demo` yang masih segar, lalu
//   node scripts/gambar-panduan.mjs [alamat] [--channel=msedge]
//
// Skrip ini MENGUBAH data: menyetujui usulan alokasi dan memberangkatkan satu kiriman.
// Jangan pernah dijalankan terhadap data sungguhan; skrip menolak bila akun contoh tidak ada.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:3000';
const channel = args.find((a) => a.startsWith('--channel='))?.split('=')[1];
const PASSWORD = 'siaga-demo-2026';
const out = new URL('../docs/panduan/gambar/', import.meta.url);
mkdirSync(out, { recursive: true });

/** Klien API kecil dengan cookie sesi, untuk menyiapkan keadaan data. */
async function apiAs(username) {
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ username, password: PASSWORD }),
  });
  if (!login.ok) throw new Error(`Akun contoh ${username} tidak bisa masuk. Pakai data seed-demo.`);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  return async (path, body) => {
    const response = await fetch(`${base}/api${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        cookie,
        origin: base,
        ...(body
          ? { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return response.json();
  };
}

const browser = await chromium.launch(channel ? { channel } : {});
const phone = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};
const desktop = { viewport: { width: 1200, height: 760 }, deviceScaleFactor: 2 };

async function signIn(username, device) {
  const context = await browser.newContext({ ...device, colorScheme: 'light', locale: 'id-ID' });
  const page = await context.newPage();
  await page.goto(base);
  await page.getByLabel('Nama pengguna').fill(username);
  await page.getByLabel('Kata sandi').fill(PASSWORD);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await page.getByRole('navigation', { name: 'Menu utama' }).waitFor();
  return page;
}

async function open(page, path) {
  await page.getByRole('navigation', { name: 'Menu utama' }).waitFor();
  await page.evaluate((to) => {
    history.pushState({}, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
}

const card = (page, heading) =>
  page.locator('section.card', { has: page.getByRole('heading', { name: heading, exact: true }) });

const shots = [];
async function shoot(target, name) {
  const path = fileURLToPath(new URL(`${name}.png`, out));
  // Bingkai fokus pada kolom yang baru diisi hanya mengganggu di gambar.
  const page = typeof target.page === 'function' ? target.page() : target;
  await page.evaluate(() => document.activeElement?.blur());
  await target.screenshot({ path, animations: 'disabled', timeout: 15_000 });
  shots.push(name);
}

// --- Keadaan awal: usulan alokasi masih terbuka.
const coordinator = await apiAs('koordinator');
const items = await coordinator('/items');
const label = (start) => {
  const item = items.find((i) => i.name.toLowerCase().startsWith(start));
  return `${item.name} (${item.unit})`;
};

const login = await (await browser.newContext({ ...phone, colorScheme: 'light' })).newPage();
await login.goto(base);
await login.getByRole('button', { name: 'Masuk' }).waitFor();
await shoot(login.locator('form'), 'masuk');

const central = await signIn('koordinator', desktop);
await shoot(central, 'koordinator-ringkasan');
await open(central, '/alokasi');
await central.locator('table').waitFor();
await shoot(central, 'koordinator-alokasi');

// --- Setujui usulan, lalu berangkatkan satu kiriman ke Posko Melati.
const plan = await coordinator('/allocation/plan');
await coordinator('/allocation/approve', {
  lines: plan.lines.map(({ requestId, warehouseId, itemId, quantity }) => ({
    requestId,
    warehouseId,
    itemId,
    quantity,
  })),
});
const shipments = await coordinator('/shipments');
const locations = await coordinator('/locations');
const locationId = (name) => locations.find((l) => l.name.includes(name)).id;
const travelling = shipments.find((s) => s.poskoId === locationId('Melati'));
const waiting = shipments.find((s) => s.id !== travelling.id);
const warehouseUser = {
  [locationId('Padang')]: 'gudang.padang',
  [locationId('Agam')]: 'gudang.agam',
};
const dispatcher = await apiAs(warehouseUser[travelling.warehouseId]);
await dispatcher(`/shipments/${travelling.id}/dispatch`, {
  driverName: 'Budi Santoso',
  vehicle: 'BA 1234 XY',
});

// Surat jalan sebelum diterima. Gambarnya juga dipakai sebagai contoh foto bukti di bawah.
await open(central, `/pengiriman/${travelling.id}/surat-jalan`);
await central.getByRole('heading', { name: 'Surat Jalan' }).waitFor();
await shoot(central.locator('article.paper'), 'surat-jalan');

// --- Petugas posko.
const posko = await signIn('posko.melati', phone);
await shoot(posko, 'posko-ringkasan');

await open(posko, '/pengiriman');
const receive = posko.locator(`[data-shipment="${travelling.id}"]`);
const counts = receive.locator('input[type=number]');
const lines = (await coordinator('/shipments')).find((s) => s.id === travelling.id).lines;
for (const [index, line] of lines.entries()) {
  await counts
    .nth(index)
    .fill(String(index === 0 ? Math.max(0, line.quantity - 2) : line.quantity));
}
await receive.getByLabel('Nama penerima').fill('Siti Rahma');
await receive.getByLabel('Catatan').fill('2 kg beras tumpah dari karung yang sobek');
await receive
  .locator('input[type=file]')
  .setInputFiles(fileURLToPath(new URL('surat-jalan.png', out)));
await receive.getByAltText('Foto bukti 1 yang akan dikirim').waitFor();
await shoot(receive, 'posko-terima');

await open(posko, '/stok');
const share = card(posko, 'Catat pembagian ke pengungsi');
await share.getByLabel('Nama barang').selectOption({ label: label('mi') });
await share.getByLabel('Jumlah').fill('120');
await share.getByLabel('Catatan').fill('Makan siang tenda A');
await shoot(share, 'posko-pembagian');

await open(posko, '/permintaan');
const ask = card(posko, 'Ajukan permintaan');
await ask.getByLabel('Urgensi').selectOption({ label: 'Kritis' });
await ask.getByLabel('Nama barang').selectOption({ label: label('air') });
await ask.getByLabel('Jumlah').fill('500');
await ask.getByLabel('Catatan').fill('Untuk 40 balita, sumur tercemar');
await shoot(ask, 'posko-permintaan');

// --- Petugas gudang.
const warehouse = await signIn(warehouseUser[waiting.warehouseId], phone);
await open(warehouse, '/pengiriman');
const dispatch = warehouse.locator(`[data-shipment="${waiting.id}"]`);
await dispatch.getByLabel('Nama sopir').fill('Andi Pratama');
await dispatch.getByLabel('Kendaraan').fill('BA 5678 ZZ');
await dispatch
  .locator('input[type=file]')
  .setInputFiles(fileURLToPath(new URL('surat-jalan.png', out)));
await dispatch.getByAltText('Foto bukti 1 yang akan dikirim').waitFor();
await shoot(dispatch, 'gudang-berangkatkan');

await open(warehouse, '/stok');
const receipt = card(warehouse, 'Catat bantuan masuk');
await receipt.getByLabel('Asal bantuan').fill('Donasi Yayasan Contoh');
await receipt.getByLabel('Nama barang').selectOption({ label: label('beras') });
await receipt.getByLabel('Jumlah').fill('1000');
const expires = new Date(Date.now() + 200 * 86_400_000).toISOString().slice(0, 10);
await receipt.locator('input[type=date]').fill(expires);
await shoot(receipt, 'gudang-bantuan-masuk');

// --- Koordinator: dokumen, laporan, data induk, audit.

await open(central, '/laporan');
await central.locator('table').waitFor();
await shoot(central, 'koordinator-laporan');

await open(central, '/data-induk');
await shoot(card(central, 'Daftar lokasi'), 'koordinator-data-induk');

await open(central, '/audit');
await central.getByRole('button', { name: 'Periksa keutuhan' }).click();
await central.getByText('Utuh:').waitFor();
await shoot(central, 'koordinator-audit');

await browser.close();
console.log(`${shots.length} gambar di docs/panduan/gambar: ${shots.join(', ')}`);
