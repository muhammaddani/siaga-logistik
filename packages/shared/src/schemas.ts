import { z } from 'zod';
import { APPROVE_BATCH, URGENCIES } from './allocation.ts';

/** Kontrak API. Dipakai server untuk validasi dan web untuk tipe data. */

export const ROLES = ['ADMIN', 'KOORDINATOR', 'GUDANG', 'POSKO'] as const;
export const LOCATION_TYPES = ['GUDANG', 'POSKO'] as const;
export const REQUEST_STATUSES = ['TERBUKA', 'TERPENUHI', 'DIBATALKAN'] as const;
export const SHIPMENT_STATUSES = ['DISIAPKAN', 'DI_JALAN', 'DITERIMA', 'DIBATALKAN'] as const;
export const MOVEMENT_KINDS = [
  'PENERIMAAN',
  'PENGIRIMAN',
  'SERAH_TERIMA',
  'DISTRIBUSI',
  'PENYESUAIAN',
  'PEMUSNAHAN',
] as const;

const MAX_QUANTITY = 10_000_000;
const id = z.number().int().positive();
const quantity = z.number().int().positive().max(MAX_QUANTITY);
const text = (max: number) => z.string().trim().min(1).max(max);
/** Tanggal kedaluwarsa (YYYY-MM-DD), atau null untuk barang yang tidak kedaluwarsa. */
const expiresOn = z.iso.date().nullable();
const note = z.string().trim().max(500).default('');

const uniqueItems = (lines: { itemId: number }[]) =>
  new Set(lines.map((line) => line.itemId)).size === lines.length;
const UNIQUE_ITEMS = { message: 'Barang yang sama tidak boleh ditulis dua kali' };

const itemLines = z
  .array(z.object({ itemId: id, quantity }))
  .min(1)
  .max(50)
  .refine(uniqueItems, UNIQUE_ITEMS);

const uniqueBatches = (lines: { itemId: number; expiresOn: string | null }[]) =>
  new Set(lines.map((line) => `${line.itemId}:${line.expiresOn}`)).size === lines.length;

export const IdParams = z.object({ id: z.coerce.number().int().positive() });

export const LoginInput = z.object({ username: text(50), password: z.string().min(1).max(200) });

export const User = z.object({
  id,
  username: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  locationId: id.nullable(),
  locationName: z.string().nullable(),
  mustChangePassword: z.boolean(),
});

/**
 * Nomor HP dalam bentuk internasional tanpa plus. 0812… dan +62812… menjadi 62812…; spasi, strip,
 * dan titik dibuang. Kosong menjadi null.
 */
export function normalizePhone(value: string): string | null {
  const digits = value.replace(/[\s().-]/g, '').replace(/^\+/, '');
  if (digits === '') return null;
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
}
const phone = z
  .string()
  .max(30)
  .transform(normalizePhone)
  .pipe(
    z
      .string()
      .regex(/^[1-9][0-9]{7,14}$/, 'Nomor HP tidak valid. Contoh: 0812 3456 7890')
      .nullable(),
  )
  .nullable()
  .default(null);

const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,50}$/, 'Gunakan 3–50 huruf kecil, angka, titik, atau strip');

export const CreateUserInput = z
  .object({
    username,
    name: text(100),
    password: z.string().min(10, 'Minimal 10 karakter').max(200),
    role: z.enum(ROLES),
    locationId: id.nullable(),
    /** Untuk kabar lewat WhatsApp atau SMS bila HP-nya belum menerima notifikasi aplikasi. */
    phone,
  })
  .refine((u) => (u.role === 'GUDANG' || u.role === 'POSKO') === (u.locationId !== null), {
    message: 'Petugas gudang dan posko wajib punya lokasi; peran lain tidak',
    path: ['locationId'],
  });

export const UserAccount = User.extend({ active: z.boolean(), phone: z.string().nullable() });
export const SetPhoneInput = z.object({ phone });
/** Saluran kabar cadangan yang aktif di server ini; null bila tidak ada. */
export const MessagingStatus = z.object({
  channel: z.enum(['WHATSAPP', 'SMS']).nullable(),
  /** Nomor milik pengguna yang bertanya. */
  phone: z.string().nullable(),
});
export type MessagingStatus = z.infer<typeof MessagingStatus>;
export const ResetPasswordInput = z.object({
  password: z.string().min(10, 'Minimal 10 karakter').max(200),
});
export const SetActiveInput = z.object({ active: z.boolean() });
export const ChangePasswordInput = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(10, 'Minimal 10 karakter').max(200),
});

const locationFields = {
  type: z.enum(LOCATION_TYPES),
  name: text(100),
  address: text(200),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  population: z.number().int().min(0).max(1_000_000),
  vulnerable: z.number().int().min(0).max(1_000_000),
};
export const CreateLocationInput = z
  .object(locationFields)
  .refine((l) => l.vulnerable <= l.population, {
    message: 'Kelompok rentan tidak boleh melebihi jumlah pengungsi',
    path: ['vulnerable'],
  });
export const Location = z.object({ id, ...locationFields, active: z.boolean() });
export const UpdateLocationInput = z.object({
  name: locationFields.name,
  address: locationFields.address,
  lat: locationFields.lat,
  lng: locationFields.lng,
  active: z.boolean(),
});

export const UpdatePopulationInput = z
  .object({ population: locationFields.population, vulnerable: locationFields.vulnerable })
  .refine((l) => l.vulnerable <= l.population, {
    message: 'Kelompok rentan tidak boleh melebihi jumlah pengungsi',
    path: ['vulnerable'],
  });

/** Isi kode batang apa adanya: angka EAN/UPC atau teks Code 128, tanpa spasi. */
export const BARCODE_PATTERN = /^[!-~]{3,64}$/;
const barcode = z.string().trim().regex(BARCODE_PATTERN, 'Kode batang 3–64 karakter tanpa spasi');

const itemFields = {
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,30}$/),
  name: text(100),
  unit: text(20),
  perPersonPerDay: z.number().positive().max(1000).nullable(),
  tracksExpiry: z.boolean(),
  /** Kode batang kemasan yang menunjuk barang ini. */
  barcodes: z
    .array(barcode)
    .max(20)
    .default([])
    .refine((codes) => new Set(codes).size === codes.length, {
      message: 'Kode batang yang sama tidak boleh ditulis dua kali',
    }),
};
export const CreateItemInput = z.object(itemFields);
export const Item = z.object({ id, ...itemFields, barcodes: z.array(z.string()) });

export const ReceiveStockInput = z.object({
  locationId: id,
  source: text(150),
  note,
  lines: z
    .array(z.object({ itemId: id, expiresOn: expiresOn.default(null), quantity }))
    .min(1)
    .max(50)
    .refine(uniqueBatches, UNIQUE_ITEMS),
});
export const DistributeInput = z.object({ locationId: id, note, lines: itemLines });
export const AdjustStockInput = z.object({
  locationId: id,
  itemId: id,
  expiresOn,
  /** Hasil hitung fisik, bukan selisih. */
  countedQuantity: z.number().int().min(0).max(MAX_QUANTITY),
  reason: text(300),
});

export const DisposeInput = z.object({
  locationId: id,
  itemId: id,
  expiresOn,
  quantity,
  reason: text(300),
});

export const StockRow = z.object({
  locationId: id,
  itemId: id,
  /** Seluruh stok fisik, termasuk yang sudah kedaluwarsa. */
  onHand: z.number().int(),
  /** Bagian yang belum kedaluwarsa. */
  usable: z.number().int(),
  reserved: z.number().int(),
  inbound: z.number().int(),
  /** Dihitung dari `usable`. */
  coverageDays: z.number().nullable(),
  batches: z.array(z.object({ expiresOn, onHand: z.number().int(), reserved: z.number().int() })),
});

export const Movement = z.object({
  id,
  locationId: id,
  itemId: id,
  expiresOn,
  kind: z.enum(MOVEMENT_KINDS),
  quantity: z.number().int(),
  note: z.string(),
  shipmentId: id.nullable(),
  actorName: z.string(),
  createdAt: z.string(),
});

export const CreateRequestInput = z.object({
  poskoId: id,
  urgency: z.enum(URGENCIES),
  note,
  lines: itemLines,
});
export const AidRequest = z.object({
  id,
  poskoId: id,
  urgency: z.enum(URGENCIES),
  status: z.enum(REQUEST_STATUSES),
  note: z.string(),
  createdByName: z.string(),
  createdAt: z.string(),
  lines: z.array(
    z.object({
      itemId: id,
      requested: z.number().int(),
      inProgress: z.number().int(),
      received: z.number().int(),
    }),
  ),
});

export const PlanLineSchema = z.object({
  requestId: id,
  poskoId: id,
  warehouseId: id,
  itemId: id,
  quantity,
  distanceKm: z.number(),
  /** true bila jaraknya jarak tempuh yang dicatat koordinator, bukan garis lurus. */
  byRoad: z.boolean(),
  score: z.object({
    total: z.number(),
    urgency: z.number(),
    shortage: z.number(),
    vulnerable: z.number(),
  }),
});
export const Plan = z.object({
  lines: z.array(PlanLineSchema),
  unmet: z.array(z.object({ itemId: id, quantity })),
  /** PETA: jarak lewat jalan dari peta; GARIS_LURUS: tanpa peta; PETA_GAGAL: peta tidak terjangkau. */
  routing: z.enum(['PETA', 'GARIS_LURUS', 'PETA_GAGAL']),
});

const routeFields = {
  warehouseId: id,
  poskoId: id,
  /** Jalan tidak bisa dilewati: usulan tidak mengambil dari gudang ini untuk posko ini. */
  blocked: z.boolean(),
  /** Jarak tempuh nyata dalam km, misalnya karena harus memutar. */
  roadKm: z.number().positive().max(10_000).nullable(),
};
export const SetRouteInput = z
  .object({ ...routeFields, note: text(300) })
  .refine((r) => r.blocked || r.roadKm !== null, {
    message: 'Tandai jalannya putus, atau isi jarak tempuhnya',
    path: ['roadKm'],
  });
export const RouteKey = z.object({ warehouseId: id, poskoId: id });
export const RouteCondition = z.object({
  ...routeFields,
  note: z.string(),
  updatedByName: z.string(),
  updatedAt: z.string(),
});

const allocationKey = (l: { requestId: number; warehouseId: number; itemId: number }) =>
  `${l.requestId}:${l.warehouseId}:${l.itemId}`;
export const ApprovePlanInput = z.object({
  lines: z
    .array(z.object({ requestId: id, warehouseId: id, itemId: id, quantity }))
    .min(1)
    .max(APPROVE_BATCH)
    .refine((lines) => new Set(lines.map(allocationKey)).size === lines.length, UNIQUE_ITEMS),
});

export const Shipment = z.object({
  id,
  requestId: id,
  warehouseId: id,
  poskoId: id,
  status: z.enum(SHIPMENT_STATUSES),
  driverName: z.string().nullable(),
  vehicle: z.string().nullable(),
  receiverName: z.string().nullable(),
  receiptNote: z.string().nullable(),
  createdAt: z.string(),
  dispatchedAt: z.string().nullable(),
  receivedAt: z.string().nullable(),
  lines: z.array(
    z.object({
      itemId: id,
      expiresOn,
      quantity: z.number().int(),
      received: z.number().int().nullable(),
    }),
  ),
  /** Foto bukti serah terima; isinya diambil terpisah lewat /photos/:id. */
  photos: z.array(
    z.object({
      id,
      stage: z.enum(['BERANGKAT', 'TIBA']),
      createdAt: z.string(),
      uploadedByName: z.string(),
    }),
  ),
});

export const DispatchInput = z.object({ driverName: text(100), vehicle: text(50) });
export const ReceiveShipmentInput = z.object({
  receiverName: text(100),
  note,
  lines: z
    .array(z.object({ itemId: id, expiresOn, received: z.number().int().min(0).max(MAX_QUANTITY) }))
    .min(1)
    .max(50)
    .refine(uniqueBatches, UNIQUE_ITEMS),
});

/** Rentang tanggal laporan, kedua ujungnya ikut dihitung. */
export const PeriodQuery = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((p) => p.from <= p.to, { message: 'Tanggal awal harus sebelum tanggal akhir' })
  .refine((p) => Date.parse(p.to) - Date.parse(p.from) <= 366 * 86_400_000, {
    message: 'Rentang laporan paling lama satu tahun',
  });

export const ReportSummary = z.object({
  items: z.array(
    z.object({
      itemId: id,
      received: z.number(),
      dispatched: z.number(),
      delivered: z.number(),
      distributed: z.number(),
      disposed: z.number(),
      adjusted: z.number(),
      lostInTransit: z.number(),
    }),
  ),
  requests: z.object({
    created: z.number().int(),
    fulfilled: z.number().int(),
    cancelled: z.number().int(),
  }),
  /** Median dalam jam; null bila belum ada data. */
  medianHours: z.object({
    requestToDelivery: z.number().nullable(),
    dispatchToDelivery: z.number().nullable(),
  }),
});

export const AuditEntry = z.object({
  id,
  actorName: z.string(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string(),
  detail: z.unknown(),
  createdAt: z.string(),
  hash: z.string(),
});
export const AuditVerification = z.object({
  valid: z.boolean(),
  checked: z.number().int(),
  brokenAt: id.nullable(),
  headId: id.nullable(),
  headHash: z.string().nullable(),
});

/** Kode penutup yang dicatat di luar sistem, misalnya "1234-ab12 cd34 ef56 7890". */
export const SealCheckInput = z.object({ seal: z.string().trim().min(1).max(100) });
export const SealCheck = z.object({
  /** COCOK: catatan itu masih ada dan rantainya utuh sampai sekarang. */
  status: z.enum(['COCOK', 'TIDAK_ADA', 'BERBEDA', 'RUSAK', 'TIDAK_TERBACA']),
  message: z.string(),
});

export const StorageStatus = z.object({
  databaseBytes: z.number(),
  photoBytes: z.number(),
  photoCount: z.number().int(),
  /** Pertambahan foto rata-rata per hari selama 7 hari terakhir. */
  photoBytesPerDay: z.number(),
  /** Ruang disk server; null bila tidak bisa dibaca. */
  diskTotalBytes: z.number().nullable(),
  diskFreeBytes: z.number().nullable(),
  /** Perkiraan hari sampai disk penuh pada laju sekarang; null bila tidak bertambah. */
  daysLeft: z.number().nullable(),
  level: z.enum(['AMAN', 'PERHATIAN', 'GENTING']),
});

/** Impor data induk dan stok awal dari CSV. Baris dibaca di browser, diperiksa di server. */
export const IMPORT_KINDS = ['lokasi', 'barang', 'stok', 'pengguna'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
/** Baris terbanyak per impor; pengguna lebih sedikit karena setiap kata sandi di-hash lambat. */
export const IMPORT_MAX_ROWS = 2000;
export const IMPORT_MAX_USERS = 500;

export const ImportLocationRow = CreateLocationInput;
export const ImportItemRow = CreateItemInput;
export const ImportStockRow = z.object({
  /** Nama lokasi persis seperti di Data induk. */
  location: text(100),
  sku: itemFields.sku,
  quantity,
  expiresOn: expiresOn.default(null),
  source: text(150),
});
export const ImportUserRow = z.object({
  username,
  name: text(100),
  role: z.enum(ROLES),
  /** Nama lokasi untuk petugas gudang dan posko; kosong untuk peran lain. */
  location: z.string().trim().max(100).nullable().default(null),
  phone,
});

export const ImportInput = z.object({
  /** true: hanya periksa dan laporkan kesalahan, tidak menyimpan apa pun. */
  check: z.boolean().default(false),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(IMPORT_MAX_ROWS),
});
export const ImportKindParams = z.object({ kind: z.enum(IMPORT_KINDS) });
export const ImportResult = z.object({
  saved: z.boolean(),
  count: z.number().int(),
  /** `row` dihitung seperti di Excel: baris 1 adalah judul kolom. */
  errors: z.array(z.object({ row: z.number().int(), message: z.string() })),
  /** Hanya untuk impor pengguna: kata sandi awal, ditampilkan sekali dan tidak disimpan. */
  passwords: z.array(z.object({ username: z.string(), password: z.string() })).optional(),
});
export type ImportResult = z.infer<typeof ImportResult>;

export const Created = z.object({ id });
export const Ok = z.object({ ok: z.literal(true) });
export const ApiError = z.object({ code: z.string(), message: z.string() });

/** Langganan Web Push dari PushSubscription.toJSON() di browser. */
export const PushSubscriptionInput = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export type PushSubscriptionInput = z.infer<typeof PushSubscriptionInput>;
export const PushEndpointInput = z.object({ endpoint: z.url().max(1000) });
export const PushKey = z.object({ publicKey: z.string() });
/** Tahap foto bukti di alamat unggah. Tanpa tahap berarti foto saat tiba, seperti versi lama. */
export const PhotoStageQuery = z.object({
  tahap: z.enum(['berangkat', 'tiba']).default('tiba'),
});
export const PushTestResult = z.object({ devices: z.number().int() });
export type PushTestResult = z.infer<typeof PushTestResult>;

export type Role = (typeof ROLES)[number];
export type User = z.infer<typeof User>;
export type UserAccount = z.infer<typeof UserAccount>;
export type Location = z.infer<typeof Location>;
export type Item = z.infer<typeof Item>;
export type StockRow = z.infer<typeof StockRow>;
export type Movement = z.infer<typeof Movement>;
export type AidRequest = z.infer<typeof AidRequest>;
export type Plan = z.infer<typeof Plan>;
export type Shipment = z.infer<typeof Shipment>;
export type ReportSummary = z.infer<typeof ReportSummary>;
export type AuditEntry = z.infer<typeof AuditEntry>;
export type AuditVerification = z.infer<typeof AuditVerification>;
export type RouteCondition = z.infer<typeof RouteCondition>;
export type SealCheck = z.infer<typeof SealCheck>;
export type StorageStatus = z.infer<typeof StorageStatus>;
