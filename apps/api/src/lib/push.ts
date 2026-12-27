import type { FastifyBaseLogger } from 'fastify';
import * as webPush from 'web-push';
import type { Config } from '../config.ts';
import { first, type Pool, type Queryable, rows } from './db.ts';
import { createMessenger, MessageError, type Messenger } from './messaging.ts';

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

/** Jeda penggabungan: kabar sejenis untuk satu orang paling sering sekali dalam rentang ini. */
export const DIGEST_MINUTES = 2;

/** Kelompok kabar yang digabung. Satu kelompok tampil sebagai satu kartu di HP (tag yang sama). */
const GROUPS = {
  kritis: {
    tag: 'permintaan-kritis',
    url: '/alokasi',
    title: (n: number) => `${n} permintaan kritis baru`,
    closing: 'Buka Alokasi untuk menanganinya.',
  },
  selisih: {
    tag: 'selisih',
    url: '/pengiriman',
    title: (n: number) => `${n} kiriman tiba dengan selisih`,
    closing: 'Telusuri penyebabnya bersama gudang dan sopir.',
  },
  siapkan: {
    tag: 'siapkan',
    url: '/pengiriman',
    title: (n: number) => `${n} kiriman baru untuk disiapkan`,
    closing: 'Siapkan barangnya dan cetak surat jalan.',
  },
  berangkat: {
    tag: 'kiriman-berangkat',
    url: '/pengiriman',
    title: (n: number) => `${n} kiriman menuju posko`,
    closing: 'Hitung isinya saat tiba.',
  },
} as const;
export type Group = keyof typeof GROUPS;

/** "A, B, C, dan 2 lainnya" */
const listOf = (labels: string[]) =>
  labels.length <= 3
    ? labels.join(', ')
    : `${labels.slice(0, 3).join(', ')}, dan ${labels.length - 3} lainnya`;

/**
 * Antrekan kabar berkelompok untuk koordinator dan admin (`to` = 'pusat') atau untuk petugas satu
 * lokasi. Setiap label mewakili satu kejadian atau satu kiriman. Bila masih ada kabar sejenis yang
 * belum terkirim, label ini digabung ke sana. Bila kabar sejenis baru saja terkirim, yang ini
 * ditahan sampai jedanya habis agar kejadian berikutnya bisa ikut digabung. Selain itu langsung
 * dikirim.
 */
export async function notifyGrouped(
  tx: Queryable,
  actorId: number,
  to: 'pusat' | { locationId: number },
  group: Group,
  message: Pick<Message, 'title' | 'body'>,
  labels: string[],
): Promise<void> {
  const g = GROUPS[group];
  // Kejadian yang bersamaan saling melihat kabar yang belum terkirim, sehingga benar-benar
  // tergabung. Kunci ini selalu diambil sebelum kunci audit (727002), jadi tidak bisa macet.
  await tx.query('SELECT pg_advisory_xact_lock(727003)');
  const result = await tx.query<{ due: boolean }>(
    `WITH recipients AS (
       SELECT u.id FROM users u
       WHERE u.active AND u.id <> $1
         AND CASE WHEN $9::int IS NULL THEN u.role IN ('ADMIN', 'KOORDINATOR')
                  ELSE u.location_id = $9 END
         -- Punya HP yang menerima notifikasi, atau nomor untuk WhatsApp/SMS.
         AND (u.phone IS NOT NULL OR EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.user_id = u.id))
     ), merged AS (
       UPDATE notifications n
       SET merged = n.merged + cardinality($2::text[]), labels = n.labels || $2::text[]
       FROM recipients r WHERE n.user_id = r.id AND n.group_key = $3 AND n.attempts = 0
       RETURNING n.user_id
     )
     INSERT INTO notifications (user_id, title, body, url, tag, group_key, merged, labels,
                                next_attempt_at)
     SELECT r.id, $4, $5, $6, $7, $3, cardinality($2::text[]), $2::text[],
            greatest(now(), coalesce(
              (SELECT g.last_sent_at + make_interval(mins => $8) FROM notification_groups g
               WHERE g.user_id = r.id AND g.group_key = $3), now()))
     FROM recipients r WHERE r.id NOT IN (SELECT user_id FROM merged)
     RETURNING next_attempt_at <= now() AS due`,
    [
      actorId,
      labels,
      group,
      message.title,
      message.body,
      g.url,
      g.tag,
      DIGEST_MINUTES,
      to === 'pusat' ? null : to.locationId,
    ],
  );
  if (result.rows.some((row) => row.due)) await tx.query(`NOTIFY ${CHANNEL}`);
}

/** Kabar satu kejadian untuk koordinator dan admin, digabung dengan yang sejenis. */
export const notifyCentral = (
  tx: Queryable,
  actorId: number,
  group: Group,
  message: Pick<Message, 'title' | 'body'>,
  label: string,
) => notifyGrouped(tx, actorId, 'pusat', group, message, [label]);

/** Judul dan isi yang dikirim: kabar tunggal apa adanya, gabungan sebagai ringkasan. */
function composed(note: {
  title: string;
  body: string;
  groupKey: string | null;
  merged: number;
  labels: string[];
}) {
  const g = note.groupKey ? GROUPS[note.groupKey as Group] : undefined;
  if (!g || note.merged <= 1) return { title: note.title, body: note.body };
  return { title: g.title(note.merged), body: `${listOf(note.labels)}. ${g.closing}` };
}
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
  groupKey: string | null;
  merged: number;
  labels: string[];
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
  config: Pick<Config, 'pushContact' | 'appOrigin'>,
  send: Send,
  log?: FastifyBaseLogger,
  message?: Messenger,
): Promise<number> {
  const keys = await vapidKeys(pool);
  const due = await rows<Due>(
    pool,
    `UPDATE notifications SET attempts = attempts + 1, next_attempt_at = now() + interval '2 minutes'
     WHERE id IN (SELECT id FROM notifications WHERE next_attempt_at <= now()
                  ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED)
     RETURNING id, user_id AS "userId", title, body, url, tag, attempts,
               pending_devices AS "pendingDevices", group_key AS "groupKey", merged, labels`,
  );
  if (due.length === 0) return 0;
  // Kabar berkelompok yang dikirim sekarang memulai jeda baru; yang menyusul akan ditahan dan digabung.
  const grouped = due.filter((n) => n.groupKey);
  if (grouped.length) {
    await pool.query(
      `INSERT INTO notification_groups (user_id, group_key, last_sent_at)
       SELECT * FROM unnest($1::int[], $2::text[]), now()
       ON CONFLICT (user_id, group_key) DO UPDATE SET last_sent_at = excluded.last_sent_at`,
      [grouped.map((n) => n.userId), grouped.map((n) => n.groupKey)],
    );
  }

  const devices = await rows<Device>(
    pool,
    `SELECT id, user_id AS "userId", endpoint, p256dh, auth FROM push_subscriptions
     WHERE user_id = ANY($1)`,
    [[...new Set(due.map((n) => n.userId))]],
  );
  const byUser = new Map<number, Device[]>();
  for (const d of devices) byUser.set(d.userId, [...(byUser.get(d.userId) ?? []), d]);
  // Pengguna tanpa HP yang menerima notifikasi mendapat kabar lewat WhatsApp/SMS bila diatur.
  const phones = new Map(
    message
      ? (
          await rows<{ id: number; phone: string }>(
            pool,
            'SELECT id, phone FROM users WHERE id = ANY($1) AND phone IS NOT NULL AND active',
            [[...new Set(due.filter((n) => !byUser.has(n.userId)).map((n) => n.userId))]],
          )
        ).map((u) => [u.id, u.phone])
      : [],
  );

  const retry = new Map<string, number[]>(); // notifikasi -> perangkat yang perlu dicoba lagi
  const gone = new Set<number>();
  const tasks = due.flatMap((note) =>
    (byUser.get(note.userId) ?? [])
      .filter((d) => note.pendingDevices === null || note.pendingDevices.includes(d.id))
      .map((device) => ({ note, device })),
  );
  const texts = due.flatMap((note) => {
    const phone = byUser.has(note.userId) ? undefined : phones.get(note.userId);
    return phone ? [{ note, phone }] : [];
  });
  await inParallel(texts, CONCURRENCY, async ({ note, phone }) => {
    try {
      await message?.(phone, { ...composed(note), link: `${config.appOrigin}${note.url}` });
    } catch (error) {
      const status = error instanceof MessageError ? error.status : 0;
      // Nomor salah atau ditolak penyedia (4xx) tidak akan berhasil dicoba ulang.
      if (status === 0 || status === 429 || status >= 500) retry.set(note.id, []);
      log?.warn({ status, notification: note.id }, 'Kabar WhatsApp/SMS gagal dikirim');
    }
  });

  await inParallel(tasks, CONCURRENCY, async ({ note, device }) => {
    // count: berapa kejadian yang diwakili notifikasi ini (lebih dari 1 bila digabung).
    const payload = JSON.stringify({
      ...composed(note),
      url: note.url,
      tag: note.tag,
      count: note.merged,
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
  const message = createMessenger(config.messaging);
  if (message) log.info(`Kabar cadangan lewat ${config.messaging.channel} aktif`);
  let running = false;
  let again = false;
  let wake: ReturnType<typeof setTimeout> | undefined;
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
        while (claimed > 0) claimed = await deliverPending(pool, config, send, log, message);
      } while (again);
      // Bangun tepat saat ringkasan yang ditahan atau coba ulang berikutnya jatuh tempo.
      const next = await first<{ ms: number | null }>(
        pool,
        'SELECT (extract(epoch FROM min(next_attempt_at) - now()) * 1000)::int AS ms FROM notifications',
      );
      clearTimeout(wake);
      if (next?.ms !== null && next?.ms !== undefined && next.ms < 30_000) {
        wake = setTimeout(() => void run(), Math.max(next.ms, 0) + 50);
      }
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
    clearTimeout(wake);
    await listener.query(`UNLISTEN ${CHANNEL}`).catch(() => {});
    listener.release();
  };
}
