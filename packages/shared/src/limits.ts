/** Batas yang dipakai server dan aplikasi web. Tanpa zod agar ringan dimuat di browser. */

/** Tahap foto bukti: saat barang berangkat dari gudang, dan saat tiba di posko. */
export const PHOTO_STAGES = ['BERANGKAT', 'TIBA'] as const;
export type PhotoStage = (typeof PHOTO_STAGES)[number];

/** Foto bukti terbanyak untuk satu tahap satu pengiriman. */
export const MAX_PHOTOS = 5;

/** Ukuran terbesar satu foto setelah dikecilkan di perangkat. */
export const MAX_PHOTO_BYTES = 1024 * 1024;

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
