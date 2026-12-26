import type { PushTestResult } from '@siaga/shared';
import { api } from './api.ts';

/** Keadaan notifikasi di perangkat ini, dari yang tidak bisa sampai yang sudah aktif. */
export type PushState = 'tidak-didukung' | 'perlu-dipasang' | 'diblokir' | 'mati' | 'aktif';

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const installed = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;

async function registration() {
  if (!('serviceWorker' in navigator)) return undefined;
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing?.active) return existing;
  // Baru dibuka pertama kali: tunggu sebentar sampai service worker siap.
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 4000)),
  ]);
}

export async function pushState(): Promise<PushState> {
  const supported = 'PushManager' in window && 'Notification' in window;
  // Safari di iPhone baru menyediakan notifikasi setelah aplikasi dipasang di layar utama.
  if (!supported) return isIos() && !installed() ? 'perlu-dipasang' : 'tidak-didukung';
  const worker = await registration();
  if (!worker) return 'tidak-didukung';
  if (Notification.permission === 'denied') return 'diblokir';
  const subscription = await worker.pushManager.getSubscription();
  return subscription && Notification.permission === 'granted' ? 'aktif' : 'mati';
}

const toBytes = (base64url: string) => {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
};
const sameKey = (key: ArrayBuffer | null, expected: Uint8Array) =>
  key !== null &&
  key.byteLength === expected.length &&
  new Uint8Array(key).every((byte, i) => byte === expected[i]);

export async function enablePush(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Izin notifikasi ditolak. Izinkan lewat pengaturan situs di browser, lalu coba lagi.'
        : 'Izin notifikasi belum diberikan.',
    );
  }
  const worker = await registration();
  if (!worker) throw new Error('Perangkat ini belum siap. Muat ulang halaman lalu coba lagi.');
  const { publicKey } = await api<{ publicKey: string }>('/push/key');
  const key = toBytes(publicKey);
  let subscription = await worker.pushManager.getSubscription();
  // Langganan lama dengan kunci server yang lain tidak akan pernah sampai: buat yang baru.
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await api('/push/subscriptions', { method: 'POST', body: subscription.toJSON() });
}

export async function disablePush(): Promise<void> {
  const subscription = await (await registration())?.pushManager.getSubscription();
  if (!subscription) return;
  // Server dilepas lebih dulu: bila gagal, langganan di perangkat tetap ada dan bisa dicoba lagi.
  await api('/push/subscriptions/remove', {
    method: 'POST',
    body: { endpoint: subscription.endpoint },
  });
  await subscription.unsubscribe();
}

export const sendTestPush = () => api<PushTestResult>('/push/test', { method: 'POST' });
