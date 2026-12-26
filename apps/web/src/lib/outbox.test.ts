import { describe, expect, it } from 'vitest';
import { ApiFailure, NetworkFailure } from './api.ts';
import { flushOutbox, type OutboxEntry, type OutboxStorage } from './outbox.ts';

const entry = (key: string, userId = 1): OutboxEntry => ({
  key,
  userId,
  label: key,
  path: '/x',
  createdAt: '2026-01-01T00:00:00Z',
});

function memory(initial: OutboxEntry[]): OutboxStorage & { entries: OutboxEntry[] } {
  const storage = {
    entries: initial,
    read: async () => storage.entries,
    update: async (change: (all: OutboxEntry[]) => OutboxEntry[]) => {
      storage.entries = change(storage.entries);
    },
  };
  return storage;
}

describe('flushOutbox', () => {
  it('mengirim berurutan dan mengosongkan antrean', async () => {
    const storage = memory([entry('a'), entry('b')]);
    const seen: string[] = [];
    await flushOutbox(storage, 1, async (e) => seen.push(e.key));
    expect(seen).toEqual(['a', 'b']);
    expect(storage.entries).toEqual([]);
  });

  it('berhenti saat sinyal putus tanpa kehilangan catatan atau kuncinya', async () => {
    const storage = memory([entry('a'), entry('b'), entry('c')]);
    await flushOutbox(storage, 1, async (e) => {
      if (e.key === 'b') throw new NetworkFailure();
    });
    expect(storage.entries.map((e) => [e.key, e.error])).toEqual([
      ['b', undefined],
      ['c', undefined],
    ]);
  });

  it('menahan catatan saat sesi habis', async () => {
    const storage = memory([entry('a')]);
    await flushOutbox(storage, 1, async () => {
      throw new ApiFailure(401, 'masuk lagi');
    });
    expect(storage.entries[0]?.error).toBeUndefined();
  });

  it('menandai yang ditolak dan tetap mengirim sisanya', async () => {
    const storage = memory([entry('a'), entry('b')]);
    const result = await flushOutbox(storage, 1, async (e) => {
      if (e.key === 'a') throw new ApiFailure(409, 'Stok tidak cukup');
    });
    expect(result).toEqual({ sent: 1, rejected: 1 });
    expect(storage.entries).toMatchObject([{ key: 'a', error: 'Stok tidak cukup' }]);
  });

  it('tidak mengirim catatan milik pengguna lain di perangkat yang sama', async () => {
    const storage = memory([entry('a', 2)]);
    const result = await flushOutbox(storage, 1, async () => undefined);
    expect(result.sent).toBe(0);
    expect(storage.entries).toHaveLength(1);
  });
});
