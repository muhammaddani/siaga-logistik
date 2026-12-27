import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { MessagingStatus, Plan } from '@siaga/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { first, rows } from '../src/lib/db.ts';
import { createMessenger, MessageError, type OutgoingMessage } from '../src/lib/messaging.ts';
import { deliverPending } from '../src/lib/push.ts';
import { type Client, idOf, startTestApp, type TestApp } from './helpers.ts';

interface Received {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

/** Bujur titik ke-n di alamat /table/v1/driving/lng,lat;lng,lat… */
const lngOf = (url: string, n: number) =>
  Number(new URL(url, 'http://x').pathname.split('/').pop()?.split(';')[n]?.split(',')[0]);

/** Server HTTP tiruan: mencatat permintaan dan menjawab sesuai `reply`. */
async function fakeServer(reply: (r: Received) => { status: number; body: unknown }) {
  const received: Received[] = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const r = { method: req.method ?? '', url: req.url ?? '', headers: req.headers, body };
      received.push(r);
      const answer = reply(r);
      res.writeHead(answer.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    received,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const message: OutgoingMessage = {
  title: 'Permintaan kritis',
  body: '#7 Posko Melati: 2 jenis barang.\nAir habis',
  link: 'https://siaga.contoh.or.id/alokasi',
};

describe('penyedia pesan', () => {
  it('WhatsApp Cloud API: templat resmi dengan judul dan isi tanpa baris baru', async () => {
    const meta = await fakeServer(() => ({ status: 200, body: { messages: [{ id: 'x' }] } }));
    const config = loadConfig({
      MESSAGE_CHANNEL: 'whatsapp',
      WHATSAPP_API_URL: meta.url,
      WHATSAPP_TOKEN: 'token-rahasia',
      WHATSAPP_PHONE_NUMBER_ID: '12345',
    });
    await createMessenger(config.messaging)?.('6281234567890', message);
    await meta.close();
    const [request] = meta.received;
    expect(request?.url).toBe('/12345/messages');
    expect(request?.headers.authorization).toBe('Bearer token-rahasia');
    expect(JSON.parse(request?.body ?? '{}')).toEqual({
      messaging_product: 'whatsapp',
      to: '6281234567890',
      type: 'template',
      template: {
        name: 'kabar_siaga',
        language: { code: 'id' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Permintaan kritis' },
              {
                type: 'text',
                text: '#7 Posko Melati: 2 jenis barang. Air habis https://siaga.contoh.or.id/alokasi',
              },
            ],
          },
        ],
      },
    });
  });

  it('SMS bergaya Twilio: Basic auth, nomor bertanda plus, dan dipotong agar tetap pendek', async () => {
    const twilio = await fakeServer(() => ({ status: 201, body: { sid: 'SM1' } }));
    const config = loadConfig({
      MESSAGE_CHANNEL: 'sms',
      SMS_API_URL: twilio.url,
      SMS_ACCOUNT_SID: 'AC1',
      SMS_AUTH_TOKEN: 'rahasia',
      SMS_FROM: 'SIAGA',
    });
    await createMessenger(config.messaging)?.('6281234567890', {
      ...message,
      body: 'x'.repeat(1000),
    });
    await twilio.close();
    const [request] = twilio.received;
    expect(request?.url).toBe('/Accounts/AC1/Messages.json');
    expect(request?.headers.authorization).toBe(
      `Basic ${Buffer.from('AC1:rahasia').toString('base64')}`,
    );
    const form = new URLSearchParams(request?.body);
    expect(form.get('To')).toBe('+6281234567890');
    expect(form.get('From')).toBe('SIAGA');
    expect(form.get('Body')?.length).toBeLessThanOrEqual(300);
    expect(form.get('Body')).toMatch(
      /^Permintaan kritis: x+… https:\/\/siaga\.contoh\.or\.id\/alokasi$/,
    );
  });

  it('menolak menyala bila akun penyedia belum lengkap, dan melaporkan status penyedia', async () => {
    expect(() => loadConfig({ MESSAGE_CHANNEL: 'whatsapp' })).toThrow(/WHATSAPP_TOKEN/);
    expect(() => loadConfig({ MESSAGE_CHANNEL: 'sms', SMS_ACCOUNT_SID: 'x' })).toThrow(/SMS_FROM/);
    const down = await fakeServer(() => ({ status: 503, body: {} }));
    const config = loadConfig({
      MESSAGE_CHANNEL: 'sms',
      SMS_API_URL: down.url,
      SMS_ACCOUNT_SID: 'AC1',
      SMS_AUTH_TOKEN: 'x',
      SMS_FROM: 'SIAGA',
    });
    const error = await createMessenger(config.messaging)?.('628111', message).catch((e) => e);
    await down.close();
    expect(error).toBeInstanceOf(MessageError);
    expect(error.status).toBe(503);
  });
});

describe('kabar cadangan lewat WhatsApp/SMS', () => {
  let t: TestApp;
  let koordinator: Client;
  let admin: Client;
  let melati: Client;
  const config = {
    pushContact: 'https://siaga.contoh.or.id',
    appOrigin: 'https://siaga.contoh.or.id',
  };

  beforeAll(async () => {
    t = await startTestApp({
      MESSAGE_CHANNEL: 'whatsapp',
      WHATSAPP_TOKEN: 'x',
      WHATSAPP_PHONE_NUMBER_ID: '1',
    });
    koordinator = await t.login('koordinator');
    admin = await t.login('admin');
    melati = await t.login('posko.melati');
  });
  afterAll(() => t.close());

  it('pengguna menyimpan nomornya sendiri; nomor dinormalkan dan tercatat di audit', async () => {
    const saved = await koordinator.post('/push/phone', { phone: '0812-3456-7890' });
    expect(saved.statusCode).toBe(200);
    const status = (await koordinator.get('/push/phone')).json<MessagingStatus>();
    expect(status).toEqual({ channel: 'WHATSAPP', phone: '6281234567890' });
    const bad = await koordinator.post('/push/phone', { phone: '12' });
    expect(bad.statusCode).toBe(400);
    const logged = await first(t.pool, `SELECT 1 FROM audit_log WHERE action = 'UBAH_NOMOR_HP'`);
    expect(logged).toBeDefined();
  });

  it('admin mengatur nomor orang lain; pengguna lain tidak bisa', async () => {
    const melatiId = await idOf(t.pool, 'users', 'Petugas Posko Melati');
    expect(
      (await admin.post(`/users/${melatiId}/phone`, { phone: '+62 811 000 111' })).statusCode,
    ).toBe(200);
    expect((await koordinator.post(`/users/${melatiId}/phone`, { phone: null })).statusCode).toBe(
      403,
    );
    const users = (await admin.get('/users')).json<{ username: string; phone: string | null }[]>();
    expect(users.find((u) => u.username === 'posko.melati')?.phone).toBe('62811000111');
  });

  it('pengguna tanpa notifikasi aplikasi mendapat WhatsApp; yang punya HP terdaftar tidak', async () => {
    await t.pool.query('DELETE FROM notifications');
    // Admin punya HP dengan notifikasi aplikasi; koordinator hanya punya nomor.
    await admin.post('/push/subscriptions', {
      endpoint: 'https://fcm.googleapis.com/fcm/send/admin-hp',
      keys: { p256dh: 'k', auth: 'a' },
    });
    const poskoId = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
    await melati.post('/requests', {
      poskoId,
      urgency: 'KRITIS',
      note: 'air habis',
      lines: [{ itemId: 1, quantity: 5 }],
    });
    const queued = await rows<{ username: string }>(
      t.pool,
      'SELECT u.username FROM notifications n JOIN users u ON u.id = n.user_id ORDER BY 1',
    );
    expect(queued.map((q) => q.username)).toEqual(['admin', 'koordinator']);

    const texts: { to: string; message: OutgoingMessage }[] = [];
    const pushes: string[] = [];
    await deliverPending(
      t.pool,
      config,
      async (subscription) => {
        pushes.push(subscription.endpoint);
      },
      undefined,
      async (to, m) => {
        texts.push({ to, message: m });
      },
    );
    expect(pushes).toEqual(['https://fcm.googleapis.com/fcm/send/admin-hp']);
    expect(texts).toEqual([
      {
        to: '6281234567890',
        message: expect.objectContaining({
          title: 'Permintaan kritis',
          link: 'https://siaga.contoh.or.id/alokasi',
        }),
      },
    ]);
    expect(await rows(t.pool, 'SELECT 1 FROM notifications')).toEqual([]);
  });

  it('penyedia sibuk dicoba ulang; nomor yang ditolak tidak', async () => {
    await t.pool.query('DELETE FROM notifications; DELETE FROM notification_groups');
    const koordinatorId = await idOf(t.pool, 'users', 'Koordinator Contoh');
    const enqueue = () =>
      t.pool.query(
        `INSERT INTO notifications (user_id, title, body, url, tag) VALUES ($1, 'Uji', 'Isi', '/', 'uji')`,
        [koordinatorId],
      );
    await enqueue();
    await deliverPending(
      t.pool,
      config,
      async () => {},
      undefined,
      async () => {
        throw new MessageError(429, 'sibuk');
      },
    );
    expect(await first<{ attempts: number }>(t.pool, 'SELECT attempts FROM notifications')).toEqual(
      {
        attempts: 1,
      },
    );
    await t.pool.query('DELETE FROM notifications');
    await enqueue();
    await deliverPending(
      t.pool,
      config,
      async () => {},
      undefined,
      async () => {
        throw new MessageError(400, 'nomor tidak terdaftar di WhatsApp');
      },
    );
    expect(await rows(t.pool, 'SELECT 1 FROM notifications')).toEqual([]);
  });
});

describe('jarak lewat jalan dari peta', () => {
  let t: TestApp;
  let koordinator: Client;
  let reachable = true;
  let osrm: Awaited<ReturnType<typeof fakeServer>>;

  beforeAll(async () => {
    // OSRM tiruan: jarak = 1000 km × nomor urut sumber + 10 km × nomor urut tujuan, agar mudah dicek.
    osrm = await fakeServer((r) => {
      if (!reachable) return { status: 503, body: {} };
      const url = new URL(r.url, 'http://x');
      const sources = (url.searchParams.get('sources') ?? '').split(';').map(Number);
      const destinations = (url.searchParams.get('destinations') ?? '').split(';').map(Number);
      return {
        status: 200,
        body: {
          code: 'Ok',
          distances: sources.map((s) => destinations.map((d) => (s + 1) * 1_000_000 + d * 10_000)),
          // Jarak titik ke jalan terdekat: titik di bujur > 120 (luar "peta") 900 km jauhnya.
          sources: sources.map((n) => ({ distance: lngOf(r.url, n) > 120 ? 900_000 : 12 })),
          destinations: destinations.map((n) => ({
            distance: lngOf(r.url, n) > 120 ? 900_000 : 12,
          })),
        },
      };
    });
    t = await startTestApp({ ROUTING_URL: osrm.url });
    koordinator = await t.login('koordinator');
  });
  afterAll(async () => {
    await t.close();
    await osrm.close();
  });

  it('usulan memakai jarak peta, menyimpannya, dan tidak bertanya ulang', async () => {
    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    expect(plan.routing).toBe('PETA');
    expect(plan.lines.every((l) => l.byRoad)).toBe(true);
    expect(plan.lines.every((l) => l.distanceKm >= 1000)).toBe(true);
    const asked = osrm.received.length;
    expect(asked).toBeGreaterThan(0);
    const stored = await first<{ n: number }>(
      t.pool,
      'SELECT count(*)::int AS n FROM road_distances',
    );
    expect(stored?.n).toBeGreaterThan(0);

    await koordinator.get('/allocation/plan');
    expect(osrm.received.length).toBe(asked);
  });

  it('tanda koordinator menang atas peta', async () => {
    const padang = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
    const melati = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
    await koordinator.post('/routes', {
      warehouseId: padang,
      poskoId: melati,
      blocked: false,
      roadKm: 7,
      note: 'Diukur di lapangan',
    });
    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    const line = plan.lines.find((l) => l.warehouseId === padang && l.poskoId === melati);
    expect(line?.distanceKm).toBe(7);
    await koordinator.post('/routes/clear', { warehouseId: padang, poskoId: melati });
  });

  it('lokasi di luar peta yang disiapkan memakai garis lurus, bukan jalan yang salah', async () => {
    // Posko dipindah jauh ke timur, di luar "peta" tiruan; OSRM tetap menempelkannya ke jalan.
    await t.pool.query(`UPDATE locations SET lng = 125 WHERE name = 'Posko Contoh Kenanga'`);
    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    const kenanga = await idOf(t.pool, 'locations', 'Posko Contoh Kenanga');
    expect(plan.routing).toBe('PETA');
    expect(plan.lines.filter((l) => l.poskoId === kenanga).every((l) => !l.byRoad)).toBe(true);
    expect(plan.lines.some((l) => l.poskoId !== kenanga && l.byRoad)).toBe(true);
  });

  it('lokasi yang dipindah dihitung ulang; peta mati berarti garis lurus dan pesan peringatan', async () => {
    await t.pool.query(`UPDATE locations SET lat = lat + 0.01 WHERE name = 'Posko Contoh Melati'`);
    reachable = false;
    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    expect(plan.routing).toBe('PETA_GAGAL');
    const melati = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
    // Melati memakai garis lurus (beberapa km); posko lain masih memakai jarak tersimpan.
    expect(plan.lines.filter((l) => l.poskoId === melati).every((l) => !l.byRoad)).toBe(true);
    expect(plan.lines.some((l) => l.poskoId !== melati && l.byRoad)).toBe(true);
    reachable = true;
  });
});
