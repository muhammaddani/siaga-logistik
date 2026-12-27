import { createECDH, randomBytes } from 'node:crypto';
import type { Plan, Shipment } from '@siaga/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateRequestDetails, WebPushError } from 'web-push';
import { first, rows } from '../src/lib/db.ts';
import { DIGEST_MINUTES, deliverPending, type Send } from '../src/lib/push.ts';
import { type Client, idOf, startTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let admin: Client;
let koordinator: Client;
let padang: Client;
let agam: Client;
let melati: Client;

const device = (name: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: `kunci-${name}`, auth: `rahasia-${name}` },
});

/** Notifikasi yang sedang antre, per nama pengguna. */
const queued = async () =>
  rows<{ username: string; title: string; body: string; url: string }>(
    t.pool,
    `SELECT u.username, n.title, n.body, n.url FROM notifications n JOIN users u ON u.id = n.user_id
     ORDER BY n.id`,
  );
const clearQueue = () => t.pool.query('DELETE FROM notifications');

beforeAll(async () => {
  t = await startTestApp();
  admin = await t.login('admin');
  koordinator = await t.login('koordinator');
  padang = await t.login('gudang.padang');
  agam = await t.login('gudang.agam');
  melati = await t.login('posko.melati');
});
afterAll(() => t.close());

describe('langganan notifikasi', () => {
  it('hanya menerima alamat milik layanan push resmi', async () => {
    const reject = [
      'http://fcm.googleapis.com/fcm/send/x',
      'https://evil.example/fcm/send/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://fcm.googleapis.com:8443/x',
      'https://localhost/x',
      'https://10.0.0.5/x',
    ];
    for (const endpoint of reject) {
      const response = await melati.post('/push/subscriptions', { ...device('x'), endpoint });
      expect([endpoint, response.statusCode]).toEqual([endpoint, 422]);
    }
    const accept = [
      'https://fcm.googleapis.com/fcm/send/a',
      'https://updates.push.services.mozilla.com/wpush/v2/b',
      'https://web.push.apple.com/c',
      'https://wns2-par02p.notify.windows.com/w/?token=d',
    ];
    for (const endpoint of accept) {
      const response = await melati.post('/push/subscriptions', { ...device('x'), endpoint });
      expect([endpoint, response.statusCode]).toEqual([endpoint, 200]);
    }
    for (const endpoint of accept) await melati.post('/push/subscriptions/remove', { endpoint });
  });

  it('kunci VAPID dibuat sekali dan tetap sama', async () => {
    const one = (await melati.get('/push/key')).json().publicKey;
    const two = (await padang.get('/push/key')).json().publicKey;
    expect(one).toBe(two);
    expect(one).toMatch(/^[A-Za-z0-9_-]{80,}$/);
  });

  it('uji notifikasi hanya bila perangkat sudah terdaftar', async () => {
    expect((await padang.post('/push/test')).statusCode).toBe(409);
    await padang.post('/push/subscriptions', device('padang'));
    expect((await padang.post('/push/test')).json()).toEqual({ devices: 1 });
    expect(await queued()).toEqual([
      expect.objectContaining({ username: 'gudang.padang', title: 'Notifikasi aktif' }),
    ]);
    await clearQueue();
  });
});

describe('siapa diberi tahu', () => {
  beforeAll(async () => {
    for (const [client, name] of [
      [admin, 'admin'],
      [koordinator, 'koordinator'],
      [agam, 'agam'],
      [melati, 'melati'],
    ] as const) {
      await client.post('/push/subscriptions', device(name));
    }
  });

  it('permintaan kritis ke pusat, bukan ke pembuatnya; yang biasa tidak mengganggu', async () => {
    const poskoId = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
    const ask = (urgency: string) =>
      melati.post('/requests', {
        poskoId,
        urgency,
        note: 'air habis',
        lines: [{ itemId: 1, quantity: 5 }],
      });
    await ask('SEDANG');
    expect(await queued()).toEqual([]);
    const created = (await ask('KRITIS')).json();
    const notes = await queued();
    expect(notes.map((n) => n.username).sort()).toEqual(['admin', 'koordinator']);
    expect(notes[0]).toMatchObject({ title: 'Permintaan kritis', url: '/alokasi' });
    expect(notes[0]?.body).toContain(`#${created.id} Posko Contoh Melati`);
    await clearQueue();
  });

  it('alokasi ke gudang asal saja, keberangkatan ke posko tujuan, selisih ke pusat', async () => {
    const melatiId = await idOf(t.pool, 'locations', 'Posko Contoh Melati');
    const padangId = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
    const plan = (await koordinator.get('/allocation/plan')).json<Plan>();
    const lines = plan.lines
      .filter((l) => l.poskoId === melatiId && l.warehouseId === padangId)
      .map(({ requestId, warehouseId, itemId, quantity }) => ({
        requestId,
        warehouseId,
        itemId,
        quantity,
      }));
    expect((await koordinator.post('/allocation/approve', { lines })).statusCode).toBe(201);
    // Gudang Padang punya perangkat; Gudang Agam tidak terlibat.
    expect((await queued()).map((n) => [n.username, n.title])).toEqual([
      ['gudang.padang', 'Kiriman baru untuk disiapkan'],
    ]);
    await clearQueue();

    const shipment = (await padang.get('/shipments'))
      .json<Shipment[]>()
      .find((s) => s.poskoId === melatiId && s.status === 'DISIAPKAN');
    if (!shipment) throw new Error('Kiriman uji tidak ada');
    await padang.post(`/shipments/${shipment.id}/dispatch`, { driverName: 'S', vehicle: 'BA 9 Z' });
    const dispatched = await queued();
    expect(dispatched.map((n) => n.username)).toEqual(['posko.melati']);
    expect(dispatched[0]?.body).toContain(`Pengiriman #${shipment.id} dari Gudang Contoh Padang`);
    await clearQueue();

    const short = await melati.post(`/shipments/${shipment.id}/receive`, {
      receiverName: 'P',
      note: 'dua karung basah',
      lines: shipment.lines.map((l, i) => ({
        itemId: l.itemId,
        expiresOn: l.expiresOn,
        received: i === 0 ? l.quantity - 2 : l.quantity,
      })),
    });
    expect(short.statusCode).toBe(200);
    const notes = await queued();
    expect(notes.map((n) => n.username).sort()).toEqual(['admin', 'koordinator']);
    expect(notes[0]).toMatchObject({ title: 'Kiriman tiba dengan selisih' });
    expect(notes[0]?.body).toContain('kurang 2 satuan: dua karung basah');
    await clearQueue();
  });
});

describe('pengiriman ke HP', () => {
  const config = {
    pushContact: 'https://siaga.contoh.or.id',
    appOrigin: 'https://siaga.contoh.or.id',
  };

  it('mengirim isi yang terenkripsi pustaka ke setiap perangkat, lalu menghapus antrean', async () => {
    await koordinator.post('/push/subscriptions', device('koordinator-2'));
    await koordinator.post('/push/test');
    const calls: Parameters<Send>[] = [];
    const sent = await deliverPending(t.pool, config, async (...args) => {
      calls.push(args);
    });
    expect(sent).toBe(1);
    expect(calls.map(([s]) => s.endpoint).sort()).toEqual([
      device('koordinator').endpoint,
      device('koordinator-2').endpoint,
    ]);
    const [subscription, payload, options] = calls[0] ?? [];
    expect(subscription?.keys.p256dh).toMatch(/^kunci-koordinator/);
    expect(JSON.parse(payload ?? '{}')).toEqual({
      title: 'Notifikasi aktif',
      body: expect.any(String),
      url: '/akun',
      tag: 'uji',
      count: 1,
    });
    expect(options).toMatchObject({ TTL: 86_400, urgency: 'high', topic: 'uji' });
    expect(options?.vapidDetails?.subject).toBe(config.pushContact);
    expect(await queued()).toEqual([]);
  });

  it('membuang langganan yang sudah tidak berlaku, dan mencoba ulang bila layanan push gagal', async () => {
    await koordinator.post('/push/test');
    const gone = device('koordinator-2').endpoint;
    await deliverPending(t.pool, config, async (subscription) => {
      if (subscription.endpoint === gone) throw new WebPushError('hilang', 410, {}, '', gone);
      throw new WebPushError('sibuk', 503, {}, '', subscription.endpoint);
    });
    const left = await rows<{ endpoint: string }>(
      t.pool,
      `SELECT endpoint FROM push_subscriptions p JOIN users u ON u.id = p.user_id
       WHERE u.username = 'koordinator'`,
    );
    expect(left.map((l) => l.endpoint)).toEqual([device('koordinator').endpoint]);
    const retry = await first<{ attempts: number; later: boolean }>(
      t.pool,
      `SELECT attempts, next_attempt_at > now() AS later FROM notifications`,
    );
    expect(retry).toEqual({ attempts: 1, later: true });
    // Belum waktunya: tidak dikirim ulang seketika.
    let again = 0;
    await deliverPending(t.pool, config, async () => {
      again += 1;
    });
    expect(again).toBe(0);
    await clearQueue();
  });

  it('coba ulang hanya ke HP yang belum menerima, bukan ke semua HP orang itu', async () => {
    await clearQueue();
    await koordinator.post('/push/subscriptions', device('koordinator-3'));
    await koordinator.post('/push/test');
    const busy = device('koordinator-3').endpoint;
    const first: string[] = [];
    await deliverPending(t.pool, config, async (subscription) => {
      first.push(subscription.endpoint);
      if (subscription.endpoint === busy) throw new WebPushError('sibuk', 503, {}, '', busy);
    });
    expect(first.sort()).toEqual([device('koordinator').endpoint, busy].sort());
    // Majukan jadwal coba ulang agar bisa diuji seketika.
    await t.pool.query('UPDATE notifications SET next_attempt_at = now()');
    const second: string[] = [];
    await deliverPending(t.pool, config, async (subscription) => {
      second.push(subscription.endpoint);
    });
    expect(second).toEqual([busy]);
    expect(await queued()).toEqual([]);
  });

  it('mengirim banyak notifikasi sekaligus, tidak satu per satu', async () => {
    await clearQueue();
    for (let i = 0; i < 40; i++) await koordinator.post('/push/test');
    const delay = 50;
    const started = Date.now();
    let sent = 0;
    let claimed = 1;
    while (claimed > 0) {
      claimed = await deliverPending(t.pool, config, async () => {
        await new Promise((resolve) => setTimeout(resolve, delay));
        sent += 1;
      });
    }
    // 40 notifikasi ke 2 HP: berurutan butuh 80 × 50 ms = 4 detik.
    expect(sent).toBe(80);
    expect(Date.now() - started).toBeLessThan(80 * delay * 0.25);
  });

  it('HP dilepas saat kata sandi direset atau akun dinonaktifkan', async () => {
    const id = await idOf(t.pool, 'users', 'Petugas Posko Melati');
    const count = async () =>
      (
        await first<{ count: number }>(
          t.pool,
          'SELECT count(*)::int AS count FROM push_subscriptions WHERE user_id = $1',
          [id],
        )
      )?.count;
    expect(await count()).toBe(1);
    await admin.post(`/users/${id}/password`, { password: 'sementara-12345' });
    expect(await count()).toBe(0);

    const agamId = await idOf(t.pool, 'users', 'Petugas Gudang Agam');
    await admin.post(`/users/${agamId}/active`, { active: false });
    const agamDevices = await first<{ count: number }>(
      t.pool,
      'SELECT count(*)::int AS count FROM push_subscriptions WHERE user_id = $1',
      [agamId],
    );
    expect(agamDevices?.count).toBe(0);
  });

  it('melepas perangkat hanya milik sendiri', async () => {
    const endpoint = device('admin').endpoint;
    await koordinator.post('/push/subscriptions/remove', { endpoint });
    const still = await first<{ count: number }>(
      t.pool,
      'SELECT count(*)::int AS count FROM push_subscriptions WHERE endpoint = $1',
      [endpoint],
    );
    expect(still?.count).toBe(1);
  });
});

describe('permintaan ke layanan push', () => {
  it('ditandatangani VAPID dan terenkripsi sehingga isinya tidak terbaca di jalan', async () => {
    // Langganan buatan dengan kunci P-256 sungguhan, seperti yang dibuat browser.
    const browserKey = createECDH('prime256v1');
    browserKey.generateKeys();
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/kunci-asli',
      keys: {
        p256dh: browserKey.getPublicKey().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    };
    await t.pool.query('DELETE FROM push_subscriptions');
    await koordinator.post('/push/subscriptions', subscription);
    await koordinator.post('/push/test');
    let request: ReturnType<typeof generateRequestDetails> | undefined;
    await deliverPending(
      t.pool,
      { pushContact: 'https://siaga.contoh.or.id', appOrigin: 'https://siaga.contoh.or.id' },
      async (s, payload, options) => {
        request = generateRequestDetails(s, payload, options);
      },
    );
    const { publicKey } = (await koordinator.get('/push/key')).json();
    expect(request?.headers.Authorization).toMatch(
      new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${publicKey}$`),
    );
    expect(request?.headers).toMatchObject({
      'Content-Encoding': 'aes128gcm',
      TTL: 86400,
      Urgency: 'high',
    });
    expect(request?.body.length).toBeGreaterThan(100);
    expect(request?.body.toString('latin1')).not.toContain('Notifikasi');
  });
});

describe('penggabungan kabar untuk pusat', () => {
  const config = {
    pushContact: 'https://siaga.contoh.or.id',
    appOrigin: 'https://siaga.contoh.or.id',
  };
  let anggrek: Client;
  let anggrekId: number;
  const kritis = async () =>
    (
      await anggrek.post('/requests', {
        poskoId: anggrekId,
        urgency: 'KRITIS',
        note: '',
        lines: [{ itemId: 1, quantity: 1 }],
      })
    ).json().id as number;
  /** Kirim yang sudah waktunya dan kembalikan isi yang sampai ke HP koordinator. */
  const deliverToCoordinator = async () => {
    const payloads: Record<string, unknown>[] = [];
    await deliverPending(t.pool, config, async (subscription, payload) => {
      if (subscription.endpoint === device('koordinator').endpoint)
        payloads.push(JSON.parse(payload));
    });
    return payloads;
  };

  beforeAll(async () => {
    await clearQueue();
    await t.pool.query('DELETE FROM notification_groups');
    // Tes sebelumnya mengganti-ganti perangkat; mulai dari satu HP untuk admin dan koordinator.
    await t.pool.query('DELETE FROM push_subscriptions');
    await admin.post('/push/subscriptions', device('admin'));
    await koordinator.post('/push/subscriptions', device('koordinator'));
    anggrek = await t.login('posko.anggrek');
    anggrekId = await idOf(t.pool, 'locations', 'Posko Contoh Anggrek');
  });

  it('kejadian yang datang sebelum terkirim digabung menjadi satu ringkasan', async () => {
    const a = await kritis();
    const b = await kritis();
    const rowsFor = await rows<{ username: string; merged: number }>(
      t.pool,
      `SELECT u.username, n.merged FROM notifications n JOIN users u ON u.id = n.user_id ORDER BY 1`,
    );
    expect(rowsFor).toEqual([
      { username: 'admin', merged: 2 },
      { username: 'koordinator', merged: 2 },
    ]);
    expect(await deliverToCoordinator()).toEqual([
      {
        title: '2 permintaan kritis baru',
        body: `#${a} Posko Contoh Anggrek, #${b} Posko Contoh Anggrek. Buka Alokasi untuk menanganinya.`,
        url: '/alokasi',
        tag: 'permintaan-kritis',
        count: 2,
      },
    ]);
  });

  it('yang menyusul tepat setelahnya ditahan sampai jedanya habis, lalu dikirim sebagai ringkasan', async () => {
    await kritis();
    const held = await first<{ wait: number }>(
      t.pool,
      'SELECT extract(epoch FROM next_attempt_at - now())::int AS wait FROM notifications LIMIT 1',
    );
    expect(held?.wait).toBeGreaterThan(DIGEST_MINUTES * 60 - 10);
    await kritis();
    await kritis();
    expect(await deliverToCoordinator()).toEqual([]);
    await t.pool.query('UPDATE notifications SET next_attempt_at = now()');
    const [summary] = await deliverToCoordinator();
    expect(summary).toMatchObject({ title: '3 permintaan kritis baru', count: 3 });
  });

  it('setelah jedanya lewat, kabar tunggal langsung dikirim apa adanya', async () => {
    await t.pool.query(
      `UPDATE notification_groups SET last_sent_at = now() - make_interval(mins => $1)`,
      [DIGEST_MINUTES + 1],
    );
    const id = await kritis();
    const [single] = await deliverToCoordinator();
    expect(single).toMatchObject({
      title: 'Permintaan kritis',
      tag: 'permintaan-kritis',
      count: 1,
    });
    expect(single?.body).toContain(`#${id} Posko Contoh Anggrek`);
  });
});

describe('penggabungan kabar untuk gudang', () => {
  const config = {
    pushContact: 'https://siaga.contoh.or.id',
    appOrigin: 'https://siaga.contoh.or.id',
  };
  let anggrek: Client;
  let anggrekId: number;
  let padangId: number;
  /** Buat permintaan kecil dari posko lalu setujui semuanya dari Gudang Padang sekaligus. */
  const approve = async (count: number) => {
    const ids: number[] = [];
    for (let i = 0; i < count; i++) {
      const created = await anggrek.post('/requests', {
        poskoId: anggrekId,
        urgency: 'SEDANG',
        note: '',
        lines: [{ itemId: 1, quantity: 1 }],
      });
      ids.push(created.json().id);
    }
    const lines = ids.map((requestId) => ({
      requestId,
      warehouseId: padangId,
      itemId: 1,
      quantity: 1,
    }));
    const approved = await koordinator.post('/allocation/approve', { lines });
    expect(approved.statusCode).toBe(201);
    return approved.json<{ shipmentIds: number[] }>().shipmentIds;
  };
  /** Kirim yang sudah waktunya dan kembalikan isi yang sampai ke HP Gudang Padang. */
  const deliverToWarehouse = async () => {
    const payloads: Record<string, unknown>[] = [];
    await deliverPending(t.pool, config, async (subscription, payload) => {
      if (subscription.endpoint === device('padang').endpoint) payloads.push(JSON.parse(payload));
    });
    return payloads;
  };

  beforeAll(async () => {
    await clearQueue();
    await t.pool.query('DELETE FROM notification_groups');
    await t.pool.query('DELETE FROM push_subscriptions');
    await padang.post('/push/subscriptions', device('padang'));
    await agam.post('/push/subscriptions', device('agam'));
    anggrek = await t.login('posko.anggrek');
    anggrekId = await idOf(t.pool, 'locations', 'Posko Contoh Anggrek');
    padangId = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
  });

  it('kiriman pertama langsung dikabarkan apa adanya, hanya ke gudang asalnya', async () => {
    const [id] = await approve(1);
    const queuedFor = (await queued()).map((n) => n.username);
    expect(queuedFor).toEqual(['gudang.padang']);
    expect(await deliverToWarehouse()).toEqual([
      {
        title: 'Kiriman baru untuk disiapkan',
        body: `Pengiriman #${id} ke Posko Contoh Anggrek disetujui koordinator. Siapkan barangnya dan cetak surat jalan.`,
        url: '/pengiriman',
        tag: 'siapkan',
        count: 1,
      },
    ]);
  });

  it('persetujuan beruntun ditahan lalu dikirim sebagai satu ringkasan per gudang', async () => {
    const first = await approve(1);
    const second = await approve(2);
    expect(await deliverToWarehouse()).toEqual([]);
    await t.pool.query('UPDATE notifications SET next_attempt_at = now()');
    const payloads = await deliverToWarehouse();
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      title: '3 kiriman baru untuk disiapkan',
      tag: 'siapkan',
      count: 3,
    });
    for (const id of [...first, ...second]) expect(payloads[0]?.body).toContain(`#${id} `);
  });

  it('satu persetujuan berisi beberapa kiriman langsung tampil sebagai ringkasan', async () => {
    await t.pool.query('DELETE FROM notification_groups');
    const ids = await approve(2);
    expect(await deliverToWarehouse()).toEqual([
      {
        title: '2 kiriman baru untuk disiapkan',
        body: `#${ids[0]} ke Posko Contoh Anggrek, #${ids[1]} ke Posko Contoh Anggrek. Siapkan barangnya dan cetak surat jalan.`,
        url: '/pengiriman',
        tag: 'siapkan',
        count: 2,
      },
    ]);
  });
});

describe('penggabungan kabar untuk posko', () => {
  const config = {
    pushContact: 'https://siaga.contoh.or.id',
    appOrigin: 'https://siaga.contoh.or.id',
  };
  let anggrek: Client;
  /** Setujui `count` kiriman dari Gudang Padang ke Posko Anggrek, lalu berangkatkan semuanya. */
  const dispatch = async (count: number) => {
    const anggrekId = await idOf(t.pool, 'locations', 'Posko Contoh Anggrek');
    const padangId = await idOf(t.pool, 'locations', 'Gudang Contoh Padang');
    const lines = [];
    for (let i = 0; i < count; i++) {
      const created = await anggrek.post('/requests', {
        poskoId: anggrekId,
        urgency: 'SEDANG',
        note: '',
        lines: [{ itemId: 1, quantity: 1 }],
      });
      lines.push({ requestId: created.json().id, warehouseId: padangId, itemId: 1, quantity: 1 });
    }
    const approved = await koordinator.post('/allocation/approve', { lines });
    const ids = approved.json<{ shipmentIds: number[] }>().shipmentIds;
    for (const id of ids) {
      const sent = await padang.post(`/shipments/${id}/dispatch`, {
        driverName: 'S',
        vehicle: 'BA 1 A',
      });
      expect(sent.statusCode).toBe(200);
    }
    return ids;
  };
  const deliverToPosko = async () => {
    const payloads: Record<string, unknown>[] = [];
    await deliverPending(t.pool, config, async (subscription, payload) => {
      if (subscription.endpoint === device('anggrek').endpoint) payloads.push(JSON.parse(payload));
    });
    return payloads;
  };

  beforeAll(async () => {
    await clearQueue();
    await t.pool.query('DELETE FROM notification_groups');
    await t.pool.query('DELETE FROM push_subscriptions');
    anggrek = await t.login('posko.anggrek');
    await anggrek.post('/push/subscriptions', device('anggrek'));
  });

  it('kiriman pertama langsung dikabarkan, yang berangkat beruntun digabung', async () => {
    const [first] = await dispatch(1);
    expect(await deliverToPosko()).toEqual([
      {
        title: 'Kiriman menuju posko',
        body: `Pengiriman #${first} dari Gudang Contoh Padang berangkat dengan BA 1 A. Hitung isinya saat tiba.`,
        url: '/pengiriman',
        tag: 'kiriman-berangkat',
        count: 1,
      },
    ]);

    const later = await dispatch(2);
    expect(await deliverToPosko()).toEqual([]);
    await t.pool.query('UPDATE notifications SET next_attempt_at = now()');
    expect(await deliverToPosko()).toEqual([
      {
        title: '2 kiriman menuju posko',
        body: `#${later[0]} dari Gudang Contoh Padang, #${later[1]} dari Gudang Contoh Padang. Hitung isinya saat tiba.`,
        url: '/pengiriman',
        tag: 'kiriman-berangkat',
        count: 2,
      },
    ]);
  });
});
