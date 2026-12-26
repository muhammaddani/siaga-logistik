import { createHash } from 'node:crypto';
import type { User } from '@siaga/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { currentUser } from './auth.ts';
import { first, type Pool, type Tx, transaction } from './db.ts';
import { conflict, invalid } from './errors.ts';

const Key = z.uuid();

/**
 * Jalankan perintah tulis tepat satu kali untuk setiap Idempotency-Key.
 *
 * Kunci, perubahan data, dan jawabannya disimpan dalam satu transaksi. Bila sinyal putus setelah
 * server menyimpan tetapi sebelum jawaban sampai, pengiriman ulang mendapat jawaban yang sama
 * tanpa mencatat stok dua kali.
 */
export async function runCommand<T extends object>(
  pool: Pool,
  request: FastifyRequest,
  work: (tx: Tx, user: User) => Promise<T>,
): Promise<T> {
  const user = currentUser(request);
  const key = Key.safeParse(request.headers['idempotency-key']);
  if (!key.success) throw invalid('Header Idempotency-Key wajib berisi UUID');
  // Foto dikirim sebagai berkas mentah: hash isinya langsung, tanpa diubah menjadi JSON.
  const fingerprint = Buffer.isBuffer(request.body)
    ? createHash('sha256')
        .update(JSON.stringify([request.method, request.url]))
        .update(request.body)
        .digest()
    : createHash('sha256')
        .update(JSON.stringify([request.method, request.url, request.body ?? null]))
        .digest();

  return transaction(pool, async (tx) => {
    const claimed = await tx.query(
      `INSERT INTO idempotency_keys (user_id, key, fingerprint) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING`,
      [user.id, key.data, fingerprint],
    );
    if (claimed.rowCount === 0) {
      const previous = await first<{ fingerprint: Buffer; response: T }>(
        tx,
        'SELECT fingerprint, response FROM idempotency_keys WHERE user_id = $1 AND key = $2',
        [user.id, key.data],
      );
      if (!previous?.fingerprint.equals(fingerprint)) {
        throw conflict('Idempotency-Key sudah dipakai untuk permintaan lain');
      }
      return previous.response;
    }
    const response = await work(tx, user);
    await tx.query('UPDATE idempotency_keys SET response = $3 WHERE user_id = $1 AND key = $2', [
      user.id,
      key.data,
      JSON.stringify(response),
    ]);
    return response;
  });
}
