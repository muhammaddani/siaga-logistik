import {
  Ok,
  PushEndpointInput,
  PushKey,
  PushSubscriptionInput,
  PushTestResult,
} from '@siaga/shared';
import { allow, currentUser } from '../lib/auth.ts';
import { conflict, invalid } from '../lib/errors.ts';
import { isPushEndpoint, notifySelf, vapidKeys } from '../lib/push.ts';
import type { App, Context } from './types.ts';

/** Perangkat terbanyak per pengguna. Yang paling lama didaftarkan dilepas lebih dulu. */
const MAX_DEVICES = 10;

export function pushRoutes(app: App, { pool }: Context) {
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
