import { createHash } from 'node:crypto';
import {
  Created,
  IdParams,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  PHOTO_TYPES,
  PhotoStageQuery,
  type PhotoType,
} from '@siaga/shared';
import { appendAudit } from '../lib/audit.ts';
import { allow, assertLocation, currentUser } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { first, insertId } from '../lib/db.ts';
import { conflict, forbidden, invalid, notFound } from '../lib/errors.ts';
import type { App, Context } from './types.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const EXTENSION: Record<PhotoType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/** Kenali jenis gambar dari isinya, bukan dari header Content-Type yang bisa dipalsukan. */
export function photoType(bytes: Buffer): PhotoType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(PNG)) return 'image/png';
  const riff = bytes.subarray(0, 4).toString('latin1') === 'RIFF';
  if (riff && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export function photoRoutes(app: App, { pool }: Context) {
  // Foto dikirim sebagai berkas mentah: lebih hemat sepertiga daripada base64 di dalam JSON.
  app.addContentTypeParser(
    [...PHOTO_TYPES],
    { parseAs: 'buffer', bodyLimit: MAX_PHOTO_BYTES },
    (_request, body, done) => done(null, body),
  );

  app.post(
    '/shipments/:id/photos',
    {
      schema: {
        tags: ['Pengiriman'],
        summary: 'Tambah foto bukti saat berangkat atau saat tiba',
        description: `Isi permintaan berupa berkas JPEG, PNG, atau WebP mentah, paling besar ${MAX_PHOTO_BYTES} byte. tahap=berangkat untuk gudang asal saat kiriman disiapkan atau di jalan; tahap=tiba (bawaan) untuk posko tujuan saat kiriman di jalan atau sudah diterima. Paling banyak ${MAX_PHOTOS} foto per tahap. Foto tidak bisa diubah atau dihapus, dan foto yang sama tercatat sekali.`,
        params: IdParams,
        querystring: PhotoStageQuery,
        response: { 201: Created },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR', 'GUDANG', 'POSKO'),
    },
    async (request, reply) => {
      const bytes = request.body;
      const type = Buffer.isBuffer(bytes) ? photoType(bytes) : null;
      if (!Buffer.isBuffer(bytes) || !type) {
        throw invalid('Berkas harus berupa foto JPEG, PNG, atau WebP');
      }
      const result = await runCommand(pool, request, async (tx, user) => {
        const { id } = request.params;
        const stage = request.query.tahap === 'berangkat' ? 'BERANGKAT' : 'TIBA';
        const shipment = await first<{ status: string; warehouseId: number; poskoId: number }>(
          tx,
          `SELECT status, warehouse_id AS "warehouseId", posko_id AS "poskoId"
           FROM shipments WHERE id = $1 FOR UPDATE`,
          [id],
        );
        if (!shipment) throw notFound('Pengiriman');
        if (stage === 'BERANGKAT') {
          // Foto berangkat dari gudang asal: saat disiapkan, atau menyusul selama di jalan.
          if (user.role === 'POSKO') throw forbidden('Foto saat berangkat diambil petugas gudang');
          assertLocation(user, shipment.warehouseId);
          if (shipment.status !== 'DISIAPKAN' && shipment.status !== 'DI_JALAN') {
            throw conflict('Foto saat berangkat hanya bisa ditambahkan sebelum barang diterima');
          }
        } else {
          if (user.role === 'GUDANG') throw forbidden('Foto saat tiba diambil petugas posko');
          assertLocation(user, shipment.poskoId);
          if (shipment.status !== 'DI_JALAN' && shipment.status !== 'DITERIMA') {
            throw conflict('Foto bukti hanya bisa ditambahkan setelah barang berangkat');
          }
        }
        const sha256 = createHash('sha256').update(bytes).digest();
        const same = await first<{ id: number }>(
          tx,
          'SELECT id FROM shipment_photos WHERE shipment_id = $1 AND sha256 = $2',
          [id, sha256],
        );
        if (same) return { id: same.id };
        const count = await first<{ count: number }>(
          tx,
          'SELECT count(*)::int AS count FROM shipment_photos WHERE shipment_id = $1 AND stage = $2',
          [id, stage],
        );
        if ((count?.count ?? 0) >= MAX_PHOTOS) {
          const when = stage === 'BERANGKAT' ? 'saat berangkat' : 'saat tiba';
          throw conflict(`Paling banyak ${MAX_PHOTOS} foto ${when} untuk satu pengiriman`);
        }
        const photoId = await insertId(
          tx,
          `INSERT INTO shipment_photos (shipment_id, uploaded_by, content_type, sha256, bytes, stage)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [id, user.id, type, sha256, bytes, stage],
        );
        // Hash foto masuk rantai audit: penggantian isi foto di database akan ketahuan.
        await appendAudit(tx, {
          actorId: user.id,
          action: 'TAMBAH_FOTO_BUKTI',
          entity: 'pengiriman',
          entityId: id,
          detail: { photoId, stage, sha256: sha256.toString('hex'), bytes: bytes.length, type },
        });
        return { id: photoId };
      });
      return reply.code(201).send(result);
    },
  );

  app.get(
    '/photos/:id',
    {
      schema: { tags: ['Pengiriman'], summary: 'Isi satu foto bukti', params: IdParams },
      preHandler: allow(pool),
    },
    async (request, reply) => {
      const user = currentUser(request);
      const photo = await first<{
        shipmentId: number;
        warehouseId: number;
        poskoId: number;
        contentType: PhotoType;
        bytes: Buffer;
      }>(
        pool,
        `SELECT p.shipment_id AS "shipmentId", s.warehouse_id AS "warehouseId",
                s.posko_id AS "poskoId", p.content_type AS "contentType", p.bytes
         FROM shipment_photos p JOIN shipments s ON s.id = p.shipment_id WHERE p.id = $1`,
        [request.params.id],
      );
      if (!photo) throw notFound('Foto');
      // Gudang asal, posko tujuan, dan pusat boleh melihat bukti serah terima.
      const { locationId } = user;
      if (locationId !== null && locationId !== photo.warehouseId && locationId !== photo.poskoId) {
        throw forbidden('Lokasi ini bukan tanggung jawab Anda');
      }
      const name = `bukti-SJ-${String(photo.shipmentId).padStart(6, '0')}-${request.params.id}`;
      return reply
        .type(photo.contentType)
        .header('Content-Disposition', `inline; filename="${name}.${EXTENSION[photo.contentType]}"`)
        .send(photo.bytes);
    },
  );
}
