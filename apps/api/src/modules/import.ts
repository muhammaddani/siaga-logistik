import { randomBytes } from 'node:crypto';
import {
  IMPORT_MAX_USERS,
  ImportInput,
  ImportItemRow,
  type ImportKind,
  ImportKindParams,
  ImportLocationRow,
  ImportResult,
  ImportStockRow,
  ImportUserRow,
} from '@siaga/shared';
import type { z } from 'zod';
import { appendAudit } from '../lib/audit.ts';
import { allow, currentUser, hashPassword } from '../lib/auth.ts';
import { runCommand } from '../lib/command.ts';
import { rows, type Tx, transaction } from '../lib/db.ts';
import { forbidden } from '../lib/errors.ts';
import { changeStock } from '../lib/stock.ts';
import type { App, Context } from './types.ts';

interface RowError {
  row: number;
  message: string;
}

/** Nomor baris seperti di Excel: baris 1 judul kolom, data mulai baris 2. */
const excelRow = (index: number) => index + 2;

/** Periksa bentuk setiap baris dengan skema yang sama dengan formulir. */
function parseRows<T extends z.ZodType>(schema: T, input: Record<string, unknown>[]) {
  const errors: RowError[] = [];
  const parsed: { row: number; value: z.output<T> }[] = [];
  input.forEach((raw, index) => {
    const result = schema.safeParse(raw);
    if (result.success) {
      parsed.push({ row: excelRow(index), value: result.data });
    } else {
      for (const issue of result.error.issues.slice(0, 3)) {
        const field = issue.path.join('.');
        errors.push({
          row: excelRow(index),
          message: field ? `${COLUMN[field] ?? field}: ${issue.message}` : issue.message,
        });
      }
    }
  });
  return { parsed, errors };
}

/** Nama kolom CSV untuk pesan kesalahan; sama dengan judul kolom di contoh. */
const COLUMN: Record<string, string> = {
  type: 'jenis',
  name: 'nama',
  address: 'alamat',
  lat: 'lintang',
  lng: 'bujur',
  population: 'pengungsi',
  vulnerable: 'rentan',
  sku: 'kode',
  unit: 'satuan',
  perPersonPerDay: 'kebutuhan_per_orang_per_hari',
  tracksExpiry: 'kedaluwarsa',
  barcodes: 'kode_batang',
  location: 'lokasi',
  quantity: 'jumlah',
  expiresOn: 'tanggal_kedaluwarsa',
  source: 'asal',
  username: 'nama_pengguna',
  role: 'peran',
  phone: 'nomor_hp',
};

/** Nilai yang muncul lebih dari sekali di berkas. */
function duplicates<T>(
  items: { row: number; value: T }[],
  key: (value: T) => string,
  what: string,
) {
  const seen = new Map<string, number>();
  const errors: RowError[] = [];
  for (const { row, value } of items) {
    const k = key(value);
    const first = seen.get(k);
    if (first !== undefined) errors.push({ row, message: `${what} sama dengan baris ${first}` });
    else seen.set(k, row);
  }
  return errors;
}

const temporaryPassword = () => randomBytes(9).toString('base64url');

/** Pemeriksaan dan penyimpanan per jenis. `save` hanya dipanggil bila tidak ada kesalahan. */
async function importKind(
  tx: Tx,
  kind: ImportKind,
  input: Record<string, unknown>[],
  actorId: number,
  save: boolean,
): Promise<ImportResult> {
  const done = (count: number, errors: RowError[], extra: Partial<ImportResult> = {}) => ({
    saved: save && errors.length === 0,
    count,
    errors: errors.sort((a, b) => a.row - b.row).slice(0, 200),
    ...extra,
  });

  if (kind === 'lokasi') {
    const { parsed, errors } = parseRows(ImportLocationRow, input);
    errors.push(...duplicates(parsed, (l) => l.name.toLowerCase(), 'Nama lokasi'));
    const taken = new Set(
      (
        await rows<{ name: string }>(
          tx,
          'SELECT lower(name) AS name FROM locations WHERE lower(name) = ANY($1)',
          [parsed.map((p) => p.value.name.toLowerCase())],
        )
      ).map((r) => r.name),
    );
    for (const { row, value } of parsed) {
      if (taken.has(value.name.toLowerCase())) {
        errors.push({ row, message: `Lokasi ${value.name} sudah ada di Data induk` });
      }
    }
    if (!save || errors.length) return done(parsed.length, errors);
    for (const { value: l } of parsed) {
      await tx.query(
        `INSERT INTO locations (type, name, address, lat, lng, population, vulnerable)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [l.type, l.name, l.address, l.lat, l.lng, l.population, l.vulnerable],
      );
    }
    await appendAudit(tx, {
      actorId,
      action: 'IMPOR_LOKASI',
      entity: 'lokasi',
      entityId: parsed.length,
      detail: { rows: parsed.map((p) => p.value) },
    });
    return done(parsed.length, errors);
  }

  if (kind === 'barang') {
    const { parsed, errors } = parseRows(ImportItemRow, input);
    errors.push(...duplicates(parsed, (i) => i.sku, 'Kode barang'));
    const codes = parsed.flatMap(({ row, value }) =>
      value.barcodes.map((code) => ({ row, value: code })),
    );
    errors.push(...duplicates(codes, (c) => c, 'Kode batang'));
    const existingSku = new Set(
      (
        await rows<{ sku: string }>(tx, 'SELECT sku FROM items WHERE sku = ANY($1)', [
          parsed.map((p) => p.value.sku),
        ])
      ).map((r) => r.sku),
    );
    const existingCode = new Map(
      (
        await rows<{ code: string; name: string }>(
          tx,
          'SELECT b.code, i.name FROM item_barcodes b JOIN items i ON i.id = b.item_id WHERE b.code = ANY($1)',
          [codes.map((c) => c.value)],
        )
      ).map((r) => [r.code, r.name]),
    );
    for (const { row, value } of parsed) {
      if (existingSku.has(value.sku))
        errors.push({ row, message: `Kode barang ${value.sku} sudah ada` });
      for (const code of value.barcodes) {
        const owner = existingCode.get(code);
        if (owner)
          errors.push({ row, message: `Kode batang ${code} sudah dipakai untuk ${owner}` });
      }
    }
    if (!save || errors.length) return done(parsed.length, errors);
    for (const { value: i } of parsed) {
      const [created] = await rows<{ id: number }>(
        tx,
        `INSERT INTO items (sku, name, unit, per_person_per_day, tracks_expiry)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [i.sku, i.name, i.unit, i.perPersonPerDay, i.tracksExpiry],
      );
      if (created && i.barcodes.length) {
        await tx.query('INSERT INTO item_barcodes (code, item_id) SELECT unnest($1::text[]), $2', [
          i.barcodes,
          created.id,
        ]);
      }
    }
    await appendAudit(tx, {
      actorId,
      action: 'IMPOR_BARANG',
      entity: 'barang',
      entityId: parsed.length,
      detail: { rows: parsed.map((p) => p.value) },
    });
    return done(parsed.length, errors);
  }

  if (kind === 'stok') {
    const { parsed, errors } = parseRows(ImportStockRow, input);
    errors.push(
      ...duplicates(
        parsed,
        (s) => `${s.location.toLowerCase()}|${s.sku}|${s.expiresOn}`,
        'Lokasi, barang, dan tanggal kedaluwarsa',
      ),
    );
    // FOR SHARE: lokasi tidak bisa ditutup di tengah impor.
    const locations = new Map(
      (
        await rows<{ id: number; name: string }>(
          tx,
          'SELECT id, lower(name) AS name FROM locations WHERE active AND lower(name) = ANY($1) FOR SHARE',
          [[...new Set(parsed.map((p) => p.value.location.toLowerCase()))]],
        )
      ).map((l) => [l.name, l.id]),
    );
    const items = new Map(
      (
        await rows<{ id: number; sku: string; name: string; tracksExpiry: boolean }>(
          tx,
          'SELECT id, sku, name, tracks_expiry AS "tracksExpiry" FROM items WHERE sku = ANY($1)',
          [[...new Set(parsed.map((p) => p.value.sku))]],
        )
      ).map((i) => [i.sku, i]),
    );
    const [today] = await rows<{ today: string }>(
      tx,
      `SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS today`,
    );
    for (const { row, value } of parsed) {
      if (!locations.has(value.location.toLowerCase())) {
        errors.push({ row, message: `Lokasi ${value.location} tidak ada atau sudah ditutup` });
      }
      const item = items.get(value.sku);
      if (!item) {
        errors.push({
          row,
          message: `Kode barang ${value.sku} tidak ada. Impor barangnya lebih dulu`,
        });
        continue;
      }
      if (item.tracksExpiry && !value.expiresOn) {
        errors.push({ row, message: `${item.name} wajib diisi tanggal kedaluwarsanya` });
      }
      if (!item.tracksExpiry && value.expiresOn) {
        errors.push({ row, message: `${item.name} tidak memakai tanggal kedaluwarsa` });
      }
      if (value.expiresOn && today && value.expiresOn <= today.today) {
        errors.push({
          row,
          message: `${item.name} sudah kedaluwarsa dan tidak boleh dicatat masuk`,
        });
      }
    }
    if (!save || errors.length) return done(parsed.length, errors);
    for (const { value: s } of parsed) {
      await changeStock(
        tx,
        [
          {
            locationId: locations.get(s.location.toLowerCase()) ?? 0,
            itemId: items.get(s.sku)?.id ?? 0,
            expiresOn: s.expiresOn,
            onHand: s.quantity,
            reserved: 0,
          },
        ],
        { kind: 'PENERIMAAN', note: `${s.source} · impor`, actorId },
      );
    }
    await appendAudit(tx, {
      actorId,
      action: 'IMPOR_STOK',
      entity: 'stok',
      entityId: parsed.length,
      detail: { rows: parsed.map((p) => p.value) },
    });
    return done(parsed.length, errors);
  }

  // Pengguna
  const { parsed, errors } = parseRows(ImportUserRow, input);
  if (input.length > IMPORT_MAX_USERS) {
    errors.push({ row: 1, message: `Paling banyak ${IMPORT_MAX_USERS} pengguna sekali impor` });
  }
  errors.push(...duplicates(parsed, (u) => u.username, 'Nama pengguna'));
  const taken = new Set(
    (
      await rows<{ username: string }>(tx, 'SELECT username FROM users WHERE username = ANY($1)', [
        parsed.map((p) => p.value.username),
      ])
    ).map((r) => r.username),
  );
  const locations = new Map(
    (
      await rows<{ id: number; name: string; type: string }>(
        tx,
        'SELECT id, lower(name) AS name, type FROM locations WHERE active AND lower(name) = ANY($1)',
        [parsed.flatMap((p) => (p.value.location ? [p.value.location.toLowerCase()] : []))],
      )
    ).map((l) => [l.name, l]),
  );
  for (const { row, value } of parsed) {
    if (taken.has(value.username))
      errors.push({ row, message: `Nama pengguna ${value.username} sudah dipakai` });
    const field = value.role === 'GUDANG' || value.role === 'POSKO';
    if (field && !value.location) {
      errors.push({ row, message: 'Petugas gudang dan posko wajib diisi lokasinya' });
    } else if (!field && value.location) {
      errors.push({
        row,
        message: 'Admin dan koordinator tidak terikat lokasi; kosongkan kolom lokasi',
      });
    } else if (field && value.location) {
      const location = locations.get(value.location.toLowerCase());
      if (!location)
        errors.push({ row, message: `Lokasi ${value.location} tidak ada atau sudah ditutup` });
      else if (location.type !== value.role) {
        errors.push({
          row,
          message: `${value.location} adalah ${location.type.toLowerCase()}, tidak cocok dengan peran ${value.role.toLowerCase()}`,
        });
      }
    }
  }
  if (!save || errors.length) return done(parsed.length, errors);
  const passwords = parsed.map((p) => ({
    username: p.value.username,
    password: temporaryPassword(),
  }));
  // scrypt dijalankan di thread pool, jadi beberapa sekaligus tetap tidak menahan server.
  const hashes = await Promise.all(passwords.map((p) => hashPassword(p.password)));
  for (const [index, { value: u }] of parsed.entries()) {
    await tx.query(
      `INSERT INTO users (username, name, role, location_id, password_hash, must_change_password, phone)
       VALUES ($1, $2, $3, $4, $5, true, $6)`,
      [
        u.username,
        u.name,
        u.role,
        u.location ? (locations.get(u.location.toLowerCase())?.id ?? null) : null,
        hashes[index],
        u.phone,
      ],
    );
  }
  await appendAudit(tx, {
    actorId,
    action: 'IMPOR_PENGGUNA',
    entity: 'pengguna',
    entityId: parsed.length,
    detail: { rows: parsed.map((p) => p.value) },
  });
  return done(parsed.length, errors, { passwords });
}

export function importRoutes(app: App, { pool }: Context) {
  app.post(
    '/import/:kind',
    {
      schema: {
        tags: ['Data induk'],
        summary: 'Impor lokasi, barang, stok awal, atau pengguna dari baris CSV',
        description:
          'Semua baris disimpan bersama, atau tidak sama sekali bila ada satu yang salah. check=true hanya memeriksa. Pengguna baru mendapat kata sandi awal acak yang dikembalikan sekali dan wajib diganti.',
        params: ImportKindParams,
        body: ImportInput,
        response: { 200: ImportResult },
      },
      preHandler: allow(pool, 'ADMIN', 'KOORDINATOR'),
    },
    async (request) => {
      const { kind } = request.params;
      const { rows: input, check } = request.body;
      const user = currentUser(request);
      if (kind === 'pengguna' && user.role !== 'ADMIN')
        throw forbidden('Hanya admin yang bisa mengimpor pengguna');
      // Pemeriksaan saja tidak mengubah apa pun, jadi tidak butuh Idempotency-Key.
      if (check) {
        return transaction(
          pool,
          (tx) => importKind(tx, kind, input, user.id, false),
          'BEGIN READ ONLY',
        );
      }
      // Pengguna tanpa runCommand: jawabannya berisi kata sandi awal dan tidak boleh disimpan untuk
      // diputar ulang. Nama pengguna yang unik sudah mencegah akun ganda bila dikirim dua kali.
      if (kind === 'pengguna') {
        return transaction(pool, (tx) => importKind(tx, kind, input, user.id, true));
      }
      return runCommand(pool, request, async (tx) => {
        const result = await importKind(tx, kind, input, user.id, true);
        // Ada kesalahan: batalkan transaksi agar tidak ada sebagian baris yang tersimpan.
        if (!result.saved) throw new ImportRejected(result);
        return result;
      }).catch((error: unknown) => {
        if (error instanceof ImportRejected) return error.result;
        throw error;
      });
    },
  );
}

class ImportRejected extends Error {
  constructor(readonly result: ImportResult) {
    super('Impor ditolak');
  }
}
