/** Batas yang dipakai server dan aplikasi web. Tanpa zod agar ringan dimuat di browser. */

/** Foto bukti serah terima terbanyak untuk satu pengiriman. */
export const MAX_PHOTOS = 5;

/** Ukuran terbesar satu foto setelah dikecilkan di perangkat. */
export const MAX_PHOTO_BYTES = 1024 * 1024;

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];
