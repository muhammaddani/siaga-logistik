import { APPROVE_BATCH } from '@siaga/shared/allocation';
import { formatNumber } from '../components/format.ts';

export interface Approval {
  requestId: number;
  warehouseId: number;
  itemId: number;
  quantity: number;
}

/**
 * Setujui usulan bertahap, paling banyak APPROVE_BATCH baris per kiriman. Setiap tahap berdiri
 * sendiri: bila satu tahap gagal, tahap sebelumnya tetap tersimpan dan hilang dari usulan, jadi
 * cukup hitung ulang lalu setujui sisanya. Mengembalikan jumlah baris yang disetujui.
 */
export async function approveInBatches(
  lines: Approval[],
  send: (batch: Approval[]) => Promise<unknown>,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<number> {
  let done = 0;
  try {
    for (let start = 0; start < lines.length; start += APPROVE_BATCH) {
      onProgress(done, lines.length);
      const batch = lines.slice(start, start + APPROVE_BATCH);
      await send(batch);
      done += batch.length;
    }
  } catch (error) {
    if (done === 0) throw error;
    const reason = (error instanceof Error ? error.message : String(error)).replace(/\.$/, '');
    throw new Error(
      `${formatNumber(done)} dari ${formatNumber(lines.length)} baris sudah disetujui. Sisanya gagal: ${reason}. Tekan Hitung ulang, lalu setujui sisanya.`,
    );
  }
  return done;
}
