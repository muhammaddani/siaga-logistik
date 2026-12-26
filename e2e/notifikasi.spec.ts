import { expect, test } from '@playwright/test';
import { open, signIn } from './helpers.ts';

/**
 * Browser uji tidak punya layanan push sungguhan, jadi PushManager di halaman diganti tiruan yang
 * bentuknya sama dengan aslinya. Yang diuji tetap sungguhan: layar Akun, server yang menyimpan
 * langganan dan mengantrekan kabar, dan service worker yang menampilkan notifikasi.
 */
function fakePushManager() {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/uji-e2e';
  let current: unknown = null;
  PushManager.prototype.getSubscription = async () => current as PushSubscription | null;
  PushManager.prototype.subscribe = async (options) => {
    const key = options?.applicationServerKey as Uint8Array;
    current = {
      endpoint,
      options: { applicationServerKey: key.slice().buffer, userVisibleOnly: true },
      toJSON: () => ({ endpoint, keys: { p256dh: 'BKunciUji', auth: 'rahasiaUji' } }),
      unsubscribe: async () => {
        current = null;
        return true;
      },
    };
    return current as PushSubscription;
  };
}

test('petugas mengaktifkan notifikasi, dan HP menampilkan kabar yang masuk', async ({
  browser,
}) => {
  const posko = await signIn(browser, 'posko.melati', { permissions: ['notifications'] });
  await posko.context().addInitScript(fakePushManager);
  await posko.reload();
  await posko.evaluate(() => navigator.serviceWorker.ready);

  await open(posko, 'Akun');
  const card = posko.locator('section.card', {
    has: posko.getByRole('heading', { name: 'Notifikasi di HP ini' }),
  });
  await expect(card).toContainText('kiriman yang berangkat menuju posko');
  // Bila gagal di sini, browser uji tidak menyediakan Push API atau service worker belum aktif.
  await expect(card).not.toContainText('tidak mendukung notifikasi');
  await card.getByRole('button', { name: 'Aktifkan notifikasi' }).click();
  await expect(card.getByText('Notifikasi aktif di perangkat ini.')).toBeVisible();
  await card.getByRole('button', { name: 'Kirim notifikasi uji' }).click();
  await expect(card.getByText('Notifikasi uji dikirim ke 1 perangkat')).toBeVisible();

  await test.step('service worker menampilkan pesan dari layanan push', async () => {
    const origin = new URL(posko.url()).origin;
    const cdp = await posko.context().newCDPSession(posko);
    const registrationId = new Promise<string>((resolve) => {
      cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
        const found = registrations.find((r) => r.scopeURL === `${origin}/` && !r.isDeleted);
        if (found) resolve(found.registrationId);
      });
    });
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin,
      registrationId: await registrationId,
      data: JSON.stringify({
        title: 'Kiriman menuju posko',
        body: 'Pengiriman #7 dari Gudang Contoh Padang berangkat.',
        url: '/pengiriman',
        tag: 'kiriman-7',
      }),
    });
    await expect
      .poll(() =>
        posko.evaluate(async () => {
          const shown = await (await navigator.serviceWorker.ready).getNotifications();
          return shown.map((n) => [n.title, n.body, n.tag, n.data?.url]);
        }),
      )
      .toContainEqual([
        'Kiriman menuju posko',
        'Pengiriman #7 dari Gudang Contoh Padang berangkat.',
        'kiriman-7',
        '/pengiriman',
      ]);
  });

  await card.getByRole('button', { name: 'Matikan' }).click();
  await expect(card.getByRole('button', { name: 'Aktifkan notifikasi' })).toBeVisible();
  // Perangkat sudah dilepas dari server: uji notifikasi tidak punya tujuan lagi.
  const response = await posko.request.post('/api/push/test', {
    headers: { origin: new URL(posko.url()).origin },
  });
  expect(response.status()).toBe(409);
});
