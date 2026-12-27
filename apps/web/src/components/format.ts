import type { AidRequest, Movement, Shipment } from '@siaga/shared';

const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

export const formatNumber = (value: number) => number.format(value);
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

/** Untuk tanggal tanpa jam (YYYY-MM-DD). */
export const formatDate = (day: string) => date.format(new Date(day));
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

/** Ukuran berkas dalam satuan yang dikenal orang awam: KB, MB, GB. */
export function formatBytes(bytes: number) {
  const units = ['byte', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${number.format(value)} ${units[unit]}`;
}

export type Tone = 'good' | 'warning' | 'critical' | 'info' | 'muted';

export const REQUEST_STATUS: Record<AidRequest['status'], [string, Tone]> = {
  TERBUKA: ['Terbuka', 'info'],
  TERPENUHI: ['Terpenuhi', 'good'],
  DIBATALKAN: ['Dibatalkan', 'muted'],
};
export const URGENCY: Record<AidRequest['urgency'], [string, Tone]> = {
  KRITIS: ['Kritis', 'critical'],
  SEDANG: ['Sedang', 'warning'],
  RENDAH: ['Rendah', 'muted'],
};
export const SHIPMENT_STATUS: Record<Shipment['status'], [string, Tone]> = {
  DISIAPKAN: ['Disiapkan', 'warning'],
  DI_JALAN: ['Di jalan', 'info'],
  DITERIMA: ['Diterima', 'good'],
  DIBATALKAN: ['Dibatalkan', 'muted'],
};
export const MOVEMENT_KIND: Record<Movement['kind'], string> = {
  PENERIMAAN: 'Bantuan masuk',
  PENGIRIMAN: 'Keluar gudang',
  SERAH_TERIMA: 'Tiba di posko',
  DISTRIBUSI: 'Dibagikan',
  PENYESUAIAN: 'Penyesuaian',
  PEMUSNAHAN: 'Dimusnahkan',
};

/** Ambang ketahanan stok, sejalan dengan target 3 hari pada perhitungan prioritas. */
export function coverageTone(days: number): [string, Tone] {
  if (days < 1) return ['Genting', 'critical'];
  if (days < 3) return ['Menipis', 'warning'];
  return ['Aman', 'good'];
}

/** Tanggal hari ini menurut jam perangkat, dalam bentuk YYYY-MM-DD. */
export function today(offsetDays = 0): string {
  const now = new Date();
  now.setDate(now.getDate() + offsetDays);
  return now.toLocaleDateString('sv');
}

/** Barang yang kedaluwarsa dalam rentang ini perlu segera disalurkan. */
export const EXPIRY_WARNING_DAYS = 30;

export function expiryBadge(expiresOn: string): [string, Tone] | null {
  if (expiresOn <= today()) return ['Kedaluwarsa', 'critical'];
  if (expiresOn <= today(EXPIRY_WARNING_DAYS)) return ['Segera salurkan', 'warning'];
  return null;
}
