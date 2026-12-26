import type { FastifyBaseLogger } from 'fastify';
import * as webPush from 'web-push';
import type { Config } from '../config.ts';
import { first, type Pool, type Queryable, rows } from './db.ts';

/** Saluran pg NOTIFY: dikirim saat transaksi tersimpan, sehingga pekerja langsung bangun. */
const CHANNEL = 'siaga_notifikasi';
/** Kabar yang lewat sehari sudah basi bagi petugas lapangan. */
const TTL_SECONDS = 24 * 3600;
const MAX_ATTEMPTS = 6;

/**
 * Layanan push resmi browser. Alamat langganan di luar daftar ini ditolak, agar server tidak
 * bisa disuruh menghubungi alamat internal (SSRF).
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge Android, Samsung Internet, Opera
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^([a-z0-9-]+\.)*push\.apple\.com$/, // Safari dan iPhone
  /^([a-z0-9-]+\.)*notify\.windows\.com$/, // Edge di Windows
];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
}

export interface Message {
  title: string;
  body: string;
  /** Halaman yang dibuka saat notifikasi disentuh. */
  url: string;
  /** Notifikasi bertanda sama menggantikan yang lama di HP, alih-alih menumpuk. */
  tag: string;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/** Kunci VAPID dibuat sekali dan disimpan di database, agar ikut tercadangkan. */
export async function vapidKeys(db: Queryable): Promise<VapidKeys> {
  const stored = await first<{ value: string }>(
    db,
    `SELECT value FROM app_settings WHERE key = 'vapid'`,
  );
  if (stored) return JSON.parse(stored.value) as VapidKeys;
  const fresh = webPush.generateVAPIDKeys();
  // Dua proses yang menyala bersamaan tetap memakai kunci yang sama.
  await db.query(
    `INSERT INTO app_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING`,
    [JSON.stringify(fresh)],
  );
  return vapidKeys(db);
}

/**
 * Antrekan notifikasi untuk pengguna aktif yang punya perangkat terdaftar, kecuali pelakunya.
 * Dipanggil di dalam transaksi kejadian; NOTIFY baru sampai ke pekerja setelah tersimpan.
 */
async function enqueue(
  tx: Queryable,
  actorId: number,
  audience: { central: true } | { locationId: number },
  message: Message,
): Promise<void> {
  const target =
    'central' in audience ? `u.role IN ('ADMIN', 'KOORDINATOR')` : 'u.location_id = $6';
  const result = await tx.query(
    `INSERT INTO notifications (user_id, title, body, url, tag)
     SELECT u.id, $1, $2, $3, $4 FROM users u
     WHERE u.active AND u.id <> $5 AND ${target}
       AND EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id)`,
    [
      message.title,
      message.body,
      message.url,
      message.tag,
      actorId,
      ...('locationId' in audience ? [audience.locationId] : []),
    ],
  );
  if (result.rowCount) await tx.query(`NOTIFY ${CHANNEL}`);
}

export const notifyCentral = (tx: Queryable, actorId: number, message: Message) =>
  enqueue(tx, actorId, { central: true }, message);

export const notifyLocation = (
  tx: Queryable,
  actorId: number,
  locationId: number,
  message: Message,
) => enqueue(tx, actorId, { locationId }, message);

/** Antrekan notifikasi uji untuk perangkat pengguna itu sendiri. Mengembalikan jumlah perangkat. */
export async function notifySelf(db: Queryable, userId: number): Promise<number> {
  const devices = await first<{ count: number }>(
    db,
    'SELECT count(*)::int AS count FROM push_subscriptions WHERE user_id = $1',
    [userId],
  );
  if (!devices?.count) return 0;
  await db.query(
    `INSERT INTO notifications (user_id, title, body, url, tag)
     VALUES ($1, 'Notifikasi aktif', 'Perangkat ini akan menerima kabar penting dari Siaga Logistik.', '/akun', 'uji')`,
    [userId],
  );
  await db.query(`NOTIFY ${CHANNEL}`);
  return devices.count;
}

export type Send = (
  subscription: webPush.PushSubscription,
  payload: string,
  options: webPush.SendOptions,
) => Promise<unknown>;

interface Due extends Message {
  id: string;
  userId: number;
  attempts: number;
  /** Perangkat yang masih harus dicoba; null berarti semua perangkat penggunanya. */
  pendingDevices: number[] | null;
}

interface Device {
  id: number;
  userId: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Kiriman ke layanan push yang berjalan bersamaan. Masing-masing bisa makan ratusan milidetik. */
const CONCURRENCY = 32;

/** Jalankan tugas dengan paling banyak `limit` sekaligus. */
async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>) {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await work(item);
    }
  });
  await Promise.all(lanes);
}

/**
 * Kirim notifikasi yang sudah waktunya, beberapa sekaligus. Setiap baris diambil dengan jatah
 * waktu, sehingga baris yang terhenti di tengah jalan dicoba lagi nanti. Coba ulang hanya ke
 * perangkat yang belum menerima. Mengembalikan jumlah notifikasi yang diambil.
 */
export async function deliverPending(
  pool: Pool,
  config: Pick<Config, 'pushContact'>,
  send: Send,
  log?: FastifyBaseLogger,
): Promise<number> {
  const keys = await vapidKeys(pool);
  const due = await rows<Due>(
    pool,
    `UPDATE notifications SET attempts = attempts + 1, next_attempt_at = now() + interval '2 minutes'
     WHERE id IN (SELECT id FROM notifications WHERE next_attempt_at <= now()
                  ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED)
     RETURNING id, user_id AS "userId", title, body, url, tag, attempts,
               pending_devices AS "pendingDevices"`,
  );
  if (due.length === 0) return 0;

  const devices = await rows<Device>(
    pool,
    `SELECT id, user_id AS "userId", endpoint, p256dh, auth FROM push_subscriptions
     WHERE user_id = ANY($1)`,
    [[...new Set(due.map((n) => n.userId))]],
  );
  const byUser = new Map<number, Device[]>();
  for (const d of devices) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d]);

  const retry = new Map<string, number[]>(); // notifikasi -> perangkat yang perlu dicoba lagi
  const gone = new Set<number>();
  const tasks = due.flatMap((note) =>
    (byUser.get(note.userId) ?? [])
      .filter((d) => note.pendingDevices === null || note.pendingDevices.includes(d.id))
      .map((device) => ({ note, device })),
  );
  await inParallel(tasks, CONCURRENCY, async ({ note, device }) => {
    const payload = JSON.stringify({
      title: note.title,
      body: note.body,
      url: note.url,
      tag: note.tag,
    });
    try {
      await send(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        payload,
        {
          vapidDetails: { subject: config.pushContact, ...keys },
          TTL: TTL_SECONDS,
          urgency: 'high',
          topic: note.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined,
          timeout: 10_000,
        },
      );
    } catch (error) {
      const status = error instanceof webPush.WebPushError ? error.statusCode : 0;
      if ([404, 410, 403].includes(status)) {
        // Langganan sudah tidak berlaku (aplikasi dihapus, izin dicabut, atau kunci berganti).
        gone.add(device.id);
      } else if (status === 0 || status === 429 || status >= 500) {
        retry.set(note.id, [...(retry.get(note.id) ?? []), device.id]);
      }
      log?.warn({ status, notification: note.id }, 'Notifikasi gagal dikirim');
    }
  });

  if (gone.size) {
    await pool.query('DELETE FROM push_subscriptions WHERE id = ANY($1)', [[...gone]]);
  }
  const done: string[] = [];
  for (const note of due) {
    const again = retry.get(note.id);
    if (again && note.attempts < MAX_ATTEMPTS) {
      // Jeda makin panjang: 1, 2, 4, 8, 16 menit.
      await pool.query(
        `UPDATE notifications SET next_attempt_at = now() + make_interval(mins => $2),
                pending_devices = $3 WHERE id = $1`,
        [note.id, 2 ** (note.attempts - 1), again],
      );
    } else {
      done.push(note.id);
    }
  }
  if (done.length) await pool.query('DELETE FROM notifications WHERE id = ANY($1)', [done]);
  return due.length;
}
/**
 * Pekerja pengirim: bangun seketika lewat LISTEN, dan memeriksa ulang tiap 30 detik untuk
 * coba ulang. Mengembalikan fungsi untuk berhenti.
 */
export async function startPushWorker(
  pool: Pool,
  config: Config,
  log: FastifyBaseLogger,
  send: Send = webPush.sendNotification,
): Promise<() => Promise<void>> {
  if (!config.pushDelivery) {
    log.info('Pengiriman notifikasi dimatikan (PUSH_DELIVERY=off)');
    return async () => {};
  }
  let running = false;
  let again = false;
  const run = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        // Terus ambil selama masih ada yang waktunya; yang dicoba ulang menunggu jadwalnya.
        let claimed = 1;
        while (claimed > 0) claimed = await deliverPending(pool, config, send, log);
      } while (again);
    } catch (error) {
      log.error(error, 'Pekerja notifikasi gagal');
    } finally {
      running = false;
    }
  };
  const listener = await pool.connect();
  listener.on('notification', () => void run());
  // Bila sambungan ini putus (misalnya database dinyalakan ulang), pemeriksaan berkala tetap jalan.
  listener.on('error', (error) => log.error(error, 'Sambungan pendengar notifikasi putus'));
  await listener.query(`LISTEN ${CHANNEL}`);
  const timer = setInterval(() => void run(), 30_000);
  void run();
  return async () => {
    clearInterval(timer);
    await listener.query(`UNLISTEN ${CHANNEL}`).catch(() => {});
    listener.release();
  };
}
