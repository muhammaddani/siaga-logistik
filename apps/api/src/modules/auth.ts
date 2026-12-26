import { ChangePasswordInput, LoginInput, Ok, User } from '@siaga/shared';
import { appendAudit } from '../lib/audit.ts';
import {
  createSession,
  currentUser,
  deleteSession,
  hashPassword,
  SESSION_COOKIE,
  SESSION_DAYS,
  signedIn,
  verifyPassword,
} from '../lib/auth.ts';
import { first, transaction } from '../lib/db.ts';
import { AppError, invalid, tooMany } from '../lib/errors.ts';
import type { App, Context } from './types.ts';

export function authRoutes(app: App, { pool, config }: Context) {
  const cookie = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
  } as const;

  const accountOf = (request: { body: unknown }) =>
    (request.body as { username: string }).username.toLowerCase();
  // Per akun dan alamat: tebakan dari satu perangkat cepat dihentikan, tanpa mengunci rekan
  // satu jaringan, karena satu posko sering berbagi satu sambungan internet.
  const perDevice = app.createRateLimit({
    max: 10,
    timeWindow: '1 minute',
    keyGenerator: (request) => `login:${request.ip}:${accountOf(request)}`,
  });
  // Per akun dari alamat mana pun: penyerang yang berganti-ganti alamat tetap dibatasi.
  // Cukup longgar agar pemilik akun yang salah ketik tidak ikut terkunci lama.
  const perAccount = app.createRateLimit({
    max: 30,
    timeWindow: '15 minutes',
    keyGenerator: (request) => `login-akun:${accountOf(request)}`,
  });

  app.post(
    '/auth/login',
    {
      schema: { tags: ['Akun'], body: LoginInput, response: { 200: Ok } },
      config: { rateLimit: { max: 100, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      for (const limit of [await perDevice(request), await perAccount(request)]) {
        if (!limit.isAllowed && limit.isExceeded) throw tooMany();
      }
      const { username, password } = request.body;
      const account = await first<{ id: number; hash: string }>(
        pool,
        'SELECT id, password_hash AS hash FROM users WHERE username = lower($1) AND active',
        [username],
      );
      if (!(await verifyPassword(password, account?.hash)) || !account) {
        throw new AppError(401, 'LOGIN_GAGAL', 'Nama pengguna atau kata sandi salah');
      }
      const token = await createSession(pool, account.id);
      reply.setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_DAYS * 86_400 });
      return { ok: true as const };
    },
  );

  app.post(
    '/auth/logout',
    { schema: { tags: ['Akun'], response: { 200: Ok } } },
    async (request, reply) => {
      const token = request.cookies[SESSION_COOKIE];
      if (token) await deleteSession(pool, token);
      reply.clearCookie(SESSION_COOKIE, cookie);
      return { ok: true as const };
    },
  );

  app.get(
    '/auth/me',
    { schema: { tags: ['Akun'], response: { 200: User } }, preHandler: signedIn(pool) },
    async (request) => currentUser(request),
  );

  app.post(
    '/auth/password',
    {
      schema: { tags: ['Akun'], body: ChangePasswordInput, response: { 200: Ok } },
      preHandler: signedIn(pool),
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const user = currentUser(request);
      const account = await first<{ hash: string }>(
        pool,
        'SELECT password_hash AS hash FROM users WHERE id = $1',
        [user.id],
      );
      if (!(await verifyPassword(request.body.currentPassword, account?.hash))) {
        throw invalid('Kata sandi saat ini salah');
      }
      if (request.body.newPassword === request.body.currentPassword) {
        throw invalid('Kata sandi baru harus berbeda');
      }
      const hash = await hashPassword(request.body.newPassword);
      // Semua sesi lama dicabut; perangkat ini langsung mendapat sesi baru.
      const token = await transaction(pool, async (tx) => {
        await tx.query(
          'UPDATE users SET password_hash = $2, must_change_password = false WHERE id = $1',
          [user.id, hash],
        );
        await tx.query('DELETE FROM sessions WHERE user_id = $1', [user.id]);
        const fresh = await createSession(tx, user.id);
        await appendAudit(tx, {
          actorId: user.id,
          action: 'GANTI_KATA_SANDI',
          entity: 'pengguna',
          entityId: user.id,
          detail: {},
        });
        return fresh;
      });
      reply.setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_DAYS * 86_400 });
      return { ok: true as const };
    },
  );
}
