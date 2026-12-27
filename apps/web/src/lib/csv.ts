import type { ImportKind } from '@siaga/shared';

/**
 * Baca CSV dari Excel atau Google Sheets. Excel berbahasa Indonesia memakai titik koma, yang lain
 * koma; pemisahnya ditebak dari baris judul. Mendukung tanda kutip, baris baru di dalam kutip,
 * dan tanda BOM di awal berkas.
 */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, '');
  const header = source.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = [';', ',', '\t'].reduce((best, d) =>
    header.split(d).length > header.split(best).length ? d : best,
  );
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === delimiter) {
      record.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  // Baris kosong di akhir berkas, atau baris yang semua selnya kosong, diabaikan.
  return records.filter((r) => r.some((cell) => cell.trim() !== ''));
}

type Cell = (value: string) => unknown;

const blank = (value: string) => value.trim() === '';
const text: Cell = (v) => v.trim();
const optionalText: Cell = (v) => (blank(v) ? null : v.trim());

/** Angka gaya Indonesia (1.234,5) maupun gaya Inggris (1234.5). */
const decimal: Cell = (v) => {
  let s = v.trim().replace(/\s/g, '');
  if (s === '') return null;
  if (s.includes(',') && s.includes('.')) s = s.replaceAll('.', '').replace(',', '.');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : v;
};

/** Bilangan bulat; titik dan koma sebagai pemisah ribuan (1.000 atau 1,000). */
const integer: Cell = (v) => {
  const s = v.trim().replace(/[\s.,](?=\d{3}(\D|$))/g, '');
  if (s === '') return 0;
  const n = Number(s);
  return Number.isInteger(n) ? n : v;
};

const yesNo: Cell = (v) => {
  const s = v.trim().toLowerCase();
  if (['ya', 'y', 'yes', 'true', '1', 'benar'].includes(s)) return true;
  if (['tidak', 't', 'no', 'n', 'false', '0', 'salah', ''].includes(s)) return false;
  return v;
};

/** Tanggal YYYY-MM-DD, atau DD/MM/YYYY dan DD-MM-YYYY seperti yang biasa diketik di Excel. */
const date: Cell = (v) => {
  const s = v.trim();
  if (s === '') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (!match) return v;
  const [, d = '', m = '', y = ''] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
};

const upper: Cell = (v) => v.trim().toUpperCase();
const list: Cell = (v) => v.split(/[\s,;|]+/).filter(Boolean);

interface Column {
  header: string;
  field: string;
  read: Cell;
  example: string;
  /** Penjelasan singkat di panduan dan pratinjau. */
  hint: string;
}

/** Kolom setiap jenis impor. Judul kolom ini juga yang dipakai berkas contoh. */
export const IMPORT_COLUMNS: Record<ImportKind, Column[]> = {
  lokasi: [
    { header: 'jenis', field: 'type', read: upper, example: 'POSKO', hint: 'GUDANG atau POSKO' },
    { header: 'nama', field: 'name', read: text, example: 'Posko Masjid Raya', hint: 'unik' },
    { header: 'alamat', field: 'address', read: text, example: 'Jl. Sudirman 1, Padang', hint: '' },
    { header: 'lintang', field: 'lat', read: decimal, example: '-0,9471', hint: 'contoh -0,9471' },
    { header: 'bujur', field: 'lng', read: decimal, example: '100,4172', hint: 'contoh 100,4172' },
    {
      header: 'pengungsi',
      field: 'population',
      read: integer,
      example: '350',
      hint: '0 untuk gudang',
    },
    {
      header: 'rentan',
      field: 'vulnerable',
      read: integer,
      example: '90',
      hint: 'balita, ibu hamil, lansia, disabilitas',
    },
  ],
  barang: [
    { header: 'kode', field: 'sku', read: upper, example: 'BRS-5KG', hint: 'unik' },
    { header: 'nama', field: 'name', read: text, example: 'Beras', hint: '' },
    { header: 'satuan', field: 'unit', read: text, example: 'kg', hint: 'kg, liter, lembar' },
    {
      header: 'kebutuhan_per_orang_per_hari',
      field: 'perPersonPerDay',
      read: decimal,
      example: '0,4',
      hint: 'kosong untuk barang tahan lama',
    },
    {
      header: 'kedaluwarsa',
      field: 'tracksExpiry',
      read: yesNo,
      example: 'ya',
      hint: 'ya atau tidak',
    },
    {
      header: 'kode_batang',
      field: 'barcodes',
      read: list,
      example: '8991234567890',
      hint: 'tidak wajib; beberapa dipisah spasi',
    },
  ],
  stok: [
    {
      header: 'lokasi',
      field: 'location',
      read: text,
      example: 'Gudang Contoh Padang',
      hint: 'nama persis seperti di Data induk',
    },
    { header: 'kode_barang', field: 'sku', read: upper, example: 'BERAS', hint: 'kode barang' },
    { header: 'jumlah', field: 'quantity', read: integer, example: '1000', hint: '' },
    {
      header: 'tanggal_kedaluwarsa',
      field: 'expiresOn',
      read: date,
      example: '31/12/2027',
      hint: 'kosong bila tidak kedaluwarsa',
    },
    {
      header: 'asal',
      field: 'source',
      read: text,
      example: 'Stok awal operasi',
      hint: 'lembaga atau sumber',
    },
  ],
  pengguna: [
    {
      header: 'nama_pengguna',
      field: 'username',
      read: (v) => v.trim().toLowerCase(),
      example: 'posko.masjidraya',
      hint: 'huruf kecil, unik',
    },
    { header: 'nama', field: 'name', read: text, example: 'Siti Rahma', hint: '' },
    {
      header: 'peran',
      field: 'role',
      read: upper,
      example: 'POSKO',
      hint: 'ADMIN, KOORDINATOR, GUDANG, atau POSKO',
    },
    {
      header: 'lokasi',
      field: 'location',
      read: optionalText,
      example: 'Posko Masjid Raya',
      hint: 'wajib untuk gudang dan posko',
    },
    {
      header: 'nomor_hp',
      field: 'phone',
      read: optionalText,
      example: '0812 3456 7890',
      hint: 'tidak wajib; untuk kabar WhatsApp/SMS',
    },
  ],
};

/** Kolom yang boleh tidak ada di berkas. */
const OPTIONAL = ['barcodes', 'phone'];

export interface ParsedImport {
  rows: Record<string, unknown>[];
  /** Judul kolom yang wajib tetapi tidak ada di berkas. */
  missing: string[];
}

/** Ubah isi CSV menjadi baris impor. Urutan kolom bebas; judulnya yang dicocokkan. */
export function readImport(kind: ImportKind, text: string): ParsedImport {
  const [header = [], ...body] = parseCsv(text);
  const names = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const columns = IMPORT_COLUMNS[kind];
  const missing = columns
    .filter((c) => !names.includes(c.header) && !OPTIONAL.includes(c.field))
    .map((c) => c.header);
  const rows = body.map((cells) => {
    const row: Record<string, unknown> = {};
    for (const column of columns) {
      const index = names.indexOf(column.header);
      if (index === -1) continue;
      row[column.field] = column.read(cells[index] ?? '');
    }
    return row;
  });
  return { rows, missing };
}

/** Berkas contoh: judul kolom dan satu baris contoh, pakai titik koma agar Excel Indonesia rapi. */
export function templateCsv(kind: ImportKind): string {
  const columns = IMPORT_COLUMNS[kind];
  const line = (cells: string[]) =>
    cells.map((c) => (/[;"\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(';');
  return `﻿${line(columns.map((c) => c.header))}\r\n${line(columns.map((c) => c.example))}\r\n`;
}

/** Simpan teks sebagai berkas di perangkat. */
export function download(name: string, content: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
