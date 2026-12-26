import { ApiFailure } from './api.ts';

/**
 * Antrean catatan yang dibuat saat tidak ada sinyal.
 *
 * Setiap catatan membawa Idempotency-Key tetap, jadi aman dikirim ulang walau tidak diketahui
 * apakah kiriman sebelumnya sempat sampai. Catatan dikirim berurutan dan hanya untuk pemiliknya.
 */
export interface OutboxEntry {
  key: string;
  userId: number;
  label: string;
  path: string;
  body?: unknown;
  createdAt: string;
  /** Alasan penolakan server. Catatan ini menunggu keputusan pengguna. */
  error?: string;
}

export interface OutboxStorage {
  read(): Promise<OutboxEntry[]>;
  update(change: (entries: OutboxEntry[]) => OutboxEntry[]): Promise<void>;
}

export type Send = (entry: OutboxEntry) => Promise<unknown>;

/** Ditolak karena isinya, bukan karena keadaan sementara: mengirim ulang tidak akan membantu. */
const isFinal = (error: unknown): error is ApiFailure =>
  error instanceof ApiFailure &&
  error.status >= 400 &&
  error.status < 500 &&
  ![401, 408, 429].includes(error.status);

export async function flushOutbox(
  storage: OutboxStorage,
  userId: number,
  send: Send,
): Promise<{ sent: number; rejected: number }> {
  let sent = 0;
  let rejected = 0;
  const pending = (await storage.read()).filter((e) => e.userId === userId && !e.error);
  for (const entry of pending) {
    try {
      await send(entry);
      await storage.update((all) => all.filter((e) => e.key !== entry.key));
      sent += 1;
    } catch (error) {
      if (!isFinal(error)) break;
      const { message } = error;
      await storage.update((all) =>
        all.map((e) => (e.key === entry.key ? { ...e, error: message } : e)),
      );
      rejected += 1;
    }
  }
  return { sent, rejected };
}
