import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Role, User } from '@siaga/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { first, type Pool, type Queryable } from './db.ts';
import { forbidden, unauthorized } from './errors.ts';

export const SESSION_COOKIE = 'siaga_sesi';
/** Panjang karena petugas posko bisa berhari-hari tanpa sinyal. Sesi bisa dicabut kapan saja. */
export const SESSION_DAYS = 7;

const SCRYPT = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, SCRYPT, (error, key) => (error ? reject(error) : resolve(key)));
  });

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

const DUMMY_HASH = `${'00'.repeat(16)}:${'00'.repeat(32)}`;

/** `stored` kosong tetap menghitung hash agar waktu respons tidak membocorkan nama pengguna. */
export async function verifyPassword(password: string, stored: string | undefined) {
  const [salt = '', key = ''] = (stored ?? DUMMY_HASH).split(':');
  const actual = await derive(password, Buffer.from(salt, 'hex'));
  return timingSafeEqual(actual, Buffer.from(key, 'hex')) && stored !== undefined;
}

const hashToken = (token: string) => createHash('sha256').update(token).digest();

export async function createSession(db: Queryable, userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [hashToken(token), userId, SESSION_DAYS],
  );
  return token;
}

export const deleteSession = (db: Queryable, token: string) =>
  db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);

const findUser = (db: Queryable, token: string) =>
  first<User>(
    db,
    `SELECT u.id, u.username, u.name, u.role, u.location_id AS "locationId",
            l.name AS "locationName", u.must_change_password AS "mustChangePassword"
     FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN locations l ON l.id = u.location_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [hashToken(token)],
  );

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
  }
}

/** preHandler: wajib masuk. Tetap terbuka bagi yang belum mengganti kata sandi awalnya. */
export const signedIn =
  (pool: Pool) =>
  async (request: FastifyRequest, _reply: FastifyReply): Promise<void> => {
    const token = request.cookies[SESSION_COOKIE];
    const user = token ? await findUser(pool, token) : undefined;
    if (!user) throw unauthorized();
    request.user = user;
  };

/** preHandler: wajib masuk, dan bila `roles` diisi, wajib salah satu peran itu. */
export const allow =
  (pool: Pool, ...roles: Role[]) =>
  async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await signedIn(pool)(request, reply);
    const user = currentUser(request);
    if (user.mustChangePassword) throw forbidden('Ganti kata sandi awal Anda lebih dulu');
    if (roles.length > 0 && !roles.includes(user.role)) throw forbidden();
  };

export function currentUser(request: FastifyRequest): User {
  if (!request.user) throw unauthorized();
  return request.user;
}

/** Petugas gudang/posko hanya boleh menyentuh lokasinya sendiri. */
export function assertLocation(user: User, locationId: number): void {
  if (user.locationId !== null && user.locationId !== locationId) {
    throw forbidden('Lokasi ini bukan tanggung jawab Anda');
  }
}
