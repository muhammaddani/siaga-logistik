import {
  IdParams,
  MessagingStatus,
  Ok,
  PushEndpointInput,
  PushKey,
  PushSubscriptionInput,
  PushTestResult,
  SetPhoneInput,
} from '@siaga/shared';
import { appendAudit } from '../lib/audit.ts';
import { allow, currentUser } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, type Tx } from '../lib/db.ts';
import { conflict, invalid, notFound } from '../lib/errors.ts';
import { isPushEndpoint, notifySelf, vapidKeys } from '../lib/push.ts';
import type { App, Context } from './types.ts';

/** Perangkat terbanyak per pengguna. Yang paling lama didaftarkan dilepas lebih dulu. */
const MAX_DEVICES = 10;

async function setPhone(tx: Tx, actorId: number, userId: number, phone: string | null) {
  const before = await first<{ phone: string | null }>(
    tx,
    'UPDATE users u SET phone = $2 FROM users old WHERE u.id = $1 AND old.id = u.id RETURNING old.phone',
    [userId, phone],
  );
  if (!before) throw notFound('Pengguna');
  await appendAudit(tx, {
    actorId,
    action: 'UBAH_NOMOR_HP',
    entity: 'pengguna',
    entityId: userId,
    detail: { before: before.phone, after: phone },
  });
  return { ok: true as const };
}

export function pushRoutes(app: App, { pool, config }: Context) {
  app.get(
    '/push/phone',
    {
      schema: {
        tags: ['Notifikasi'],
        summary: 'Nomor HP sendiri dan saluran WhatsApp/SMS yang aktif di server',
        response: { 200: MessagingStatus },
      },
      preHandler: allow(pool),
    },
    async (request) => {
      const row = await first<{ phone: string | null }>(
        pool,
        'SELECT phone FROM users WHERE id = $1',
        [currentUser(request).id],
      );
      return { channel: config.messaging.channel, phone: row?.phone ?? null };
    },
  );

  app.post(
    '/push/phone',
    {
      schema: {
        tags: ['Notifikasi'],
        summary: 'Ubah nomor HP sendiri untuk kabar WhatsApp/SMS',
        body: SetPhoneInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool),
    },
    (request) =>
      runCommand(pool, request, (tx, user) => setPhone(tx, user.id, user.id, request.body.phone)),
  );

  app.post(
    '/users/:id/phone',
    {
      schema: {
        tags: ['Data induk'],
        summary: 'Ubah nomor HP pengguna lain',
        params: IdParams,
        body: SetPhoneInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool, 'ADMIN'),
    },
    (request) =>
      runCommand(pool, request, (tx, user) =>
        setPhone(tx, user.id, request.params.id, request.body.phone),
      ),
  );

  app.get(
    '/push/key',
    {
      schema: { tags: ['Notifikasi'], summary: 'Kunci publik VAPID', response: { 200: PushKey } },
      preHandler: allow(pool),
    },
    async () => ({ publicKey: (await vapidKeys(pool)).publicKey }),
  );

  app.post(
    '/push/subscriptions',
    {
      schema: {
        tags: ['Notifikasi'],
        summary: 'Aktifkan notifikasi di perangkat ini',
        description:
          'Alamat langganan harus milik layanan push resmi browser. Perangkat yang sebelumnya terdaftar atas nama orang lain dipindahkan ke pengguna ini.',
        body: PushSubscriptionInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool),
    },
    async (request) => {
      const user = currentUser(request);
      const { endpoint, keys } = request.body;
      if (!isPushEndpoint(endpoint)) {
        throw invalid('Alamat notifikasi tidak dikenal. Pakai browser yang didukung.');
      }
      await pool.query(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, $3, $4)
         ON CONFLICT (endpoint) DO UPDATE
           SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
               created_at = now()`,
        [user.id, endpoint, keys.p256dh, keys.auth],
      );
      await pool.query(
        `DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN (
           SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2)`,
        [user.id, MAX_DEVICES],
      );
      return { ok: true as const };
    },
  );

  app.post(
    '/push/subscriptions/remove',
    {
      schema: {
        tags: ['Notifikasi'],
        summary: 'Matikan notifikasi di perangkat ini',
        body: PushEndpointInput,
        response: { 200: Ok },
      },
      preHandler: allow(pool),
    },
    async (request) => {
      await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2', [
        request.body.endpoint,
        currentUser(request).id,
      ]);
      return { ok: true as const };
    },
  );

  app.post(
    '/push/test',
    {
      schema: {
        tags: ['Notifikasi'],
        summary: 'Kirim notifikasi uji ke perangkat sendiri',
        response: { 200: PushTestResult },
      },
      preHandler: allow(pool),
    },
    async (request) => {
      const devices = await notifySelf(pool, currentUser(request).id);
      if (devices === 0) throw conflict('Belum ada perangkat dengan notifikasi aktif');
      return { devices };
    },
  );
}
