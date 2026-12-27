import { statfs } from 'node:fs/promises';
import { StorageStatus } from '@siaga/shared';
import { allow } from '../lib/auth.ts';
import { first } from '../lib/db.ts';
import type { App, Context } from './types.ts';

/** Sisa ruang di bawah ini, atau perkiraan penuh dalam sekian hari, perlu segera ditangani. */
const CRITICAL = { freeShare: 0.05, days: 7 };
const WARNING = { freeShare: 0.15, days: 30 };

/** Ruang disk tempat berkas ini berada; null bila sistem berkas tidak mau menjawab. */
async function disk(path: string) {
  try {
    const s = await statfs(path);
    return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch {
    return null;
  }
}

export function systemRoutes(app: App, { pool, config }: Context) {
  app.get(
    '/system/storage',
    {
      schema: {
        tags: ['Sistem'],
        summary: 'Besar database dan foto bukti, sisa ruang disk, dan perkiraan kapan penuh',
        response: { 200: StorageStatus },
      },
      preHandler: allow(pool, 'ADMIN'),
    },
    async () => {
      const usage = await first<{
        databaseBytes: number;
        photoBytes: number;
        photoCount: number;
        recentBytes: number;
      }>(
        pool,
        `SELECT pg_database_size(current_database())::float8 AS "databaseBytes",
                coalesce(sum(octet_length(bytes)), 0)::float8 AS "photoBytes",
                count(*)::int AS "photoCount",
                coalesce(sum(octet_length(bytes))
                  FILTER (WHERE created_at > now() - interval '7 days'), 0)::float8 AS "recentBytes"
         FROM shipment_photos`,
      );
      const { databaseBytes = 0, photoBytes = 0, photoCount = 0, recentBytes = 0 } = usage ?? {};
      const photoBytesPerDay = recentBytes / 7;
      const space = await disk(config.storagePath);
      const daysLeft =
        space && photoBytesPerDay > 0 ? Math.floor(space.free / photoBytesPerDay) : null;
      const freeShare = space && space.total > 0 ? space.free / space.total : null;
      const below = (limit: { freeShare: number; days: number }) =>
        (freeShare !== null && freeShare < limit.freeShare) ||
        (daysLeft !== null && daysLeft < limit.days);
      return {
        databaseBytes,
        photoBytes,
        photoCount,
        photoBytesPerDay,
        diskTotalBytes: space?.total ?? null,
        diskFreeBytes: space?.free ?? null,
        daysLeft,
        level: below(CRITICAL) ? 'GENTING' : below(WARNING) ? 'PERHATIAN' : 'AMAN',
      } as const;
    },
  );
}
