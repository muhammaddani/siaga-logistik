import type { AidRequest, Movement, Shipment } from '@siaga/shared';

const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

export const formatNumber = (value: number) => number.format(value);
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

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
};

/** Ambang ketahanan stok, sejalan dengan target 3 hari pada perhitungan prioritas. */
export function coverageTone(days: number): [string, Tone] {
  if (days < 1) return ['Genting', 'critical'];
  if (days < 3) return ['Menipis', 'warning'];
  return ['Aman', 'good'];
}
