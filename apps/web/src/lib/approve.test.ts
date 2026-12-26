import { APPROVE_BATCH } from '@siaga/shared/allocation';
import { describe, expect, it } from 'vitest';
import { type Approval, approveInBatches } from './approve.ts';

const lines = (count: number): Approval[] =>
  Array.from({ length: count }, (_, i) => ({
    requestId: i + 1,
    warehouseId: 1,
    itemId: 1,
    quantity: 1,
  }));

describe('persetujuan alokasi bertahap', () => {
  it('membagi usulan panjang tanpa melewati batas server dan tanpa baris terlewat', async () => {
    const sent: Approval[][] = [];
    const all = lines(APPROVE_BATCH * 2 + 194);
    const done = await approveInBatches(all, async (batch) => {
      sent.push(batch);
    });
    expect(sent.map((b) => b.length)).toEqual([APPROVE_BATCH, APPROVE_BATCH, 194]);
    expect(sent.flat()).toEqual(all);
    expect(done).toBe(all.length);
  });

  it('usulan pendek tetap satu kiriman', async () => {
    let calls = 0;
    await approveInBatches(lines(3), async () => {
      calls++;
    });
    expect(calls).toBe(1);
  });

  it('bila gagal di tengah, memberi tahu berapa yang sudah tersimpan dan berhenti', async () => {
    let calls = 0;
    const attempt = approveInBatches(lines(APPROVE_BATCH * 3), async () => {
      calls++;
      if (calls === 2)
        throw new Error('Ada permintaan yang sudah tidak terbuka. Muat ulang usulan.');
    });
    await expect(attempt).rejects.toThrow(
      '500 dari 1.500 baris sudah disetujui. Sisanya gagal: Ada permintaan yang sudah tidak terbuka. Muat ulang usulan. Tekan Hitung ulang, lalu setujui sisanya.',
    );
    expect(calls).toBe(2);
  });

  it('bila tahap pertama gagal, pesan aslinya diteruskan apa adanya', async () => {
    await expect(
      approveInBatches(lines(10), async () => {
        throw new Error('Stok habis');
      }),
    ).rejects.toThrow(/^Stok habis$/);
  });
});
