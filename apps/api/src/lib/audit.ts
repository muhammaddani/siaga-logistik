import { createHash } from 'node:crypto';
import { type AuditVerification, SEAL_HEX, type SealCheck } from '@siaga/shared';
import { first, type Queryable, rows, type Tx } from './db.ts';

const GENESIS = '0'.repeat(64);

export interface AuditEvent {
  actorId: number;
  action: string;
  entity: string;
  entityId: number | string;
  detail: unknown;
}

interface HashedFields {
  prevHash: string;
  actorId: number;
  action: string;
  entity: string;
  entityId: string;
  detail: string;
  createdAt: string;
}

const hashOf = (f: HashedFields) =>
  createHash('sha256')
    .update(
      JSON.stringify([
        f.prevHash,
        f.actorId,
        f.action,
        f.entity,
        f.entityId,
        f.detail,
        f.createdAt,
      ]),
    )
    .digest('hex');

/**
 * Tambahkan satu catatan ke rantai audit. Panggil PALING AKHIR dalam transaksi: kuncinya global
 * dan ditahan sampai commit, jadi mengunci baris lain sesudahnya bisa menyebabkan deadlock.
 */
export async function appendAudit(tx: Tx, event: AuditEvent): Promise<void> {
  await tx.query('SELECT pg_advisory_xact_lock(727002)');
  const last = await first<{ hash: string }>(
    tx,
    'SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1',
  );
  const fields: HashedFields = {
    prevHash: last?.hash ?? GENESIS,
    actorId: event.actorId,
    action: event.action,
    entity: event.entity,
    entityId: String(event.entityId),
    detail: JSON.stringify(event.detail),
    createdAt: new Date().toISOString(),
  };
  await tx.query(
    `INSERT INTO audit_log (actor_id, action, entity, entity_id, detail, created_at, prev_hash, hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      fields.actorId,
      fields.action,
      fields.entity,
      fields.entityId,
      fields.detail,
      fields.createdAt,
      fields.prevHash,
      hashOf(fields),
    ],
  );
}

/** Hitung ulang seluruh rantai. Baris yang diubah, disisipkan, atau dihapus di tengah ketahuan. */
export async function verifyAudit(db: Queryable): Promise<AuditVerification> {
  const BATCH = 1000;
  let prevHash = GENESIS;
  let lastId = 0;
  let checked = 0;
  for (;;) {
    const batch = await rows<HashedFields & { id: number; hash: string }>(
      db,
      `SELECT id, actor_id AS "actorId", action, entity, entity_id AS "entityId",
              detail::text AS detail, created_at AS "createdAt", prev_hash AS "prevHash", hash
       FROM audit_log WHERE id > $1 ORDER BY id LIMIT ${BATCH}`,
      [lastId],
    );
    for (const row of batch) {
      if (row.prevHash !== prevHash || hashOf(row) !== row.hash) {
        return { valid: false, checked, brokenAt: row.id, headId: null, headHash: null };
      }
      prevHash = row.hash;
      lastId = row.id;
      checked += 1;
    }
    if (batch.length < BATCH) {
      return {
        valid: true,
        checked,
        brokenAt: null,
        headId: checked > 0 ? lastId : null,
        headHash: checked > 0 ? prevHash : null,
      };
    }
  }
}

/**
 * Cocokkan kode penutup yang dicatat dulu dengan isi database sekarang. Menangkap yang tidak
 * terlihat dari rantai saja: catatan akhir yang dipotong, atau seluruh rantai yang ditulis ulang.
 */
export async function checkSeal(db: Queryable, seal: string): Promise<SealCheck> {
  const match = /^#?(\d+)-([0-9a-f]+)$/i.exec(seal.replace(/\s+/g, ''));
  if (!match) {
    return {
      status: 'TIDAK_TERBACA',
      message: 'Kode penutup tidak terbaca. Bentuknya nomor, strip, lalu 16 huruf dan angka.',
    };
  }
  const id = Number(match[1]);
  const prefix = (match[2] ?? '').toLowerCase();
  if (prefix.length !== SEAL_HEX) {
    return {
      status: 'TIDAK_TERBACA',
      message: `Bagian hash kode penutup harus ${SEAL_HEX} huruf dan angka. Periksa salinannya.`,
    };
  }
  const chain = await verifyAudit(db);
  if (!chain.valid) {
    return {
      status: 'RUSAK',
      message: `Rantai rusak pada catatan #${chain.brokenAt}. Jangan ubah database; segera selidiki.`,
    };
  }
  const row = await first<{ hash: string }>(db, 'SELECT hash FROM audit_log WHERE id = $1', [id]);
  if (!row) {
    return {
      status: 'TIDAK_ADA',
      message: `Catatan #${id} sudah tidak ada. Catatan terakhir sekarang #${chain.headId ?? 0}: jejak audit dipotong.`,
    };
  }
  if (!row.hash.startsWith(prefix)) {
    return {
      status: 'BERBEDA',
      message: `Catatan #${id} berbeda dari yang dicatat. Jejak audit sampai catatan itu telah ditulis ulang.`,
    };
  }
  return {
    status: 'COCOK',
    message: `Cocok. Catatan #${id} dan semua catatan sebelumnya tidak berubah sejak kode ini dicatat.`,
  };
}
