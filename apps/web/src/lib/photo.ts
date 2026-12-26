import { MAX_PHOTO_BYTES } from '@siaga/shared/limits';

/** Ukuran sisi terpanjang dan mutu JPEG yang dicoba berurutan sampai foto cukup kecil. */
const ATTEMPTS = [
  [1600, 0.8],
  [1280, 0.7],
  [1024, 0.6],
] as const;

/**
 * Kecilkan foto kamera agar ringan dikirim lewat jaringan lemah, biasanya menjadi 200–400 KB.
 * Menggambar ulang di kanvas juga membuang data EXIF, termasuk lokasi GPS tempat foto diambil.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Foto ini tidak bisa dibaca. Coba ambil ulang dengan kamera.');
  }
  try {
    for (const [side, quality] of ATTEMPTS) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Perangkat ini tidak bisa mengolah foto.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality),
      );
      if (blob && blob.size <= MAX_PHOTO_BYTES) return blob;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('Foto terlalu besar meski sudah dikecilkan. Coba foto lain.');
}
