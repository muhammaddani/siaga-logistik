import type {
  AidRequest,
  AuditEntry,
  Item,
  Location,
  Movement,
  Plan,
  RouteCondition,
  Shipment,
  StockRow,
  StorageStatus,
  User,
  UserAccount,
} from '@siaga/shared';
import { infiniteQueryOptions, QueryClient, queryOptions, useQuery } from '@tanstack/react-query';
import type { Persister } from '@tanstack/react-query-persist-client';
import { del, get, set, update } from 'idb-keyval';
import { ApiFailure, api, NetworkFailure } from './api.ts';
import { flushOutbox, type OutboxEntry, type OutboxStorage } from './outbox.ts';

const WEEK = 7 * 86_400_000;
const CACHE_KEY = 'siaga-cache';
const OUTBOX_KEY = 'siaga-outbox';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: WEEK,
      staleTime: 5_000,
      refetchInterval: 30_000,
      // Status online dari browser tidak bisa dipercaya; coba saja dan pakai data tersimpan.
      networkMode: 'always',
      retry: (count, error) => error instanceof NetworkFailure && count < 1,
    },
    mutations: { networkMode: 'always' },
  },
});

export const persistOptions = {
  maxAge: WEEK,
  buster: __APP_VERSION__,
  persister: {
    persistClient: (client) => set(CACHE_KEY, client),
    restoreClient: () => get(CACHE_KEY),
    removeClient: () => del(CACHE_KEY),
  } satisfies Persister,
};

const resource = <T>(name: string, path = `/${name}`) =>
  queryOptions({ queryKey: [name], queryFn: () => api<T>(path) });

const PAGE = 100;
/** Riwayat panjang: halaman berikutnya diambil dari id terkecil halaman sebelumnya. */
const history = <T extends { id: number }>(name: string, path = `/${name}`) =>
  infiniteQueryOptions({
    queryKey: [name],
    queryFn: ({ pageParam }) => api<T[]>(pageParam ? `${path}?before=${pageParam}` : path),
    initialPageParam: 0,
    getNextPageParam: (page) => (page.length < PAGE ? undefined : page.at(-1)?.id),
    refetchInterval: false,
  });

export const queries = {
  me: resource<User>('me', '/auth/me'),
  locations: resource<Location[]>('locations'),
  items: resource<Item[]>('items'),
  stock: resource<StockRow[]>('stock'),
  movements: history<Movement>('movements', '/stock/movements'),
  requests: resource<AidRequest[]>('requests'),
  shipments: resource<Shipment[]>('shipments'),
  plan: resource<Plan>('plan', '/allocation/plan'),
  users: resource<UserAccount[]>('users'),
  audit: history<AuditEntry>('audit'),
  routes: resource<RouteCondition[]>('routes'),
  storage: resource<StorageStatus>('storage', '/system/storage'),
};

export function useMe(): User {
  const { data } = useQuery(queries.me);
  if (!data) throw new Error('useMe dipakai sebelum masuk');
  return data;
}

/** Nama lokasi dan barang untuk ditampilkan dari id. */
export function useNames() {
  const { data: locations = [] } = useQuery(queries.locations);
  const { data: items = [] } = useQuery(queries.items);
  const locationById = new Map(locations.map((l) => [l.id, l]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  return {
    locations,
    items,
    location: (id: number) => locationById.get(id)?.name ?? `Lokasi #${id}`,
    item: (id: number) => itemById.get(id)?.name ?? `Barang #${id}`,
    activeLocations: locations.filter((l) => l.active),
    unit: (id: number) => itemById.get(id)?.unit ?? '',
  };
}

const OUTBOX_QUERY = ['outbox'];

const outboxStorage: OutboxStorage = {
  read: async () => (await get<OutboxEntry[]>(OUTBOX_KEY)) ?? [],
  update: async (change) => {
    await update<OutboxEntry[]>(OUTBOX_KEY, (all) => change(all ?? []));
    await queryClient.invalidateQueries({ queryKey: OUTBOX_QUERY });
  },
};

export function useOutbox(userId: number): OutboxEntry[] {
  const { data = [] } = useQuery({
    queryKey: OUTBOX_QUERY,
    queryFn: outboxStorage.read,
    staleTime: 0,
  });
  return data.filter((entry) => entry.userId === userId);
}

export const discardOutbox = (key: string) =>
  outboxStorage.update((all) => all.filter((entry) => entry.key !== key));

export const refreshData = () =>
  queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== OUTBOX_QUERY[0] });

const send = (entry: Pick<OutboxEntry, 'path' | 'body' | 'key'>) =>
  api(entry.path, { method: 'POST', body: entry.body, key: entry.key });

/** Web Locks memastikan dua tab tidak mengirim antrean yang sama bersamaan. */
export async function syncOutbox(userId: number): Promise<void> {
  const { sent } = await navigator.locks.request('siaga-sync', () =>
    flushOutbox(outboxStorage, userId, send),
  );
  if (sent > 0) await refreshData();
}

export interface Command {
  path: string;
  body?: unknown;
  /** Diisi untuk pekerjaan lapangan: bila tidak ada sinyal, simpan di antrean dengan nama ini. */
  offlineLabel?: string;
}

/** Kirim perintah tulis. Mengembalikan 'antre' bila disimpan untuk dikirim nanti. */
export async function runCommand(userId: number, command: Command): Promise<'terkirim' | 'antre'> {
  const { path, body, offlineLabel } = command;
  const entry = { key: crypto.randomUUID(), path, body };
  const enqueue = async (label: string) => {
    const createdAt = new Date().toISOString();
    await outboxStorage.update((all) => [...all, { ...entry, userId, label, createdAt }]);
    // Periksa sambungan sekarang juga agar spanduk "tidak ada sinyal" segera tampil.
    void queryClient.invalidateQueries({ queryKey: queries.me.queryKey });
    return 'antre' as const;
  };

  // Jangan menyalip catatan yang lebih dulu antre: urutan stok bisa jadi salah.
  const waiting = (await outboxStorage.read()).some((e) => e.userId === userId && !e.error);
  if (offlineLabel && waiting) {
    const result = await enqueue(offlineLabel);
    void syncOutbox(userId);
    return result;
  }
  try {
    await send(entry);
  } catch (error) {
    if (error instanceof NetworkFailure && offlineLabel) return enqueue(offlineLabel);
    throw error;
  }
  await refreshData();
  return 'terkirim';
}

/** `me` tidak ikut dihapus karena sedang dipantau App; ia diambil ulang setelahnya. */
const forgetOthers = () =>
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== queries.me.queryKey[0] });

export async function login(username: string, password: string): Promise<void> {
  await api('/auth/login', { method: 'POST', body: { username, password } });
  forgetOthers();
  await queryClient.fetchQuery({ ...queries.me, staleTime: 0 });
}

/** Hapus data tersimpan dari perangkat. Antrean dibiarkan agar catatan tidak hilang. */
export async function forgetSession(): Promise<void> {
  forgetOthers();
  await persistOptions.persister.removeClient();
  await queryClient.resetQueries({ queryKey: queries.me.queryKey });
}

export const isSignedOut = (error: unknown) => error instanceof ApiFailure && error.status === 401;
