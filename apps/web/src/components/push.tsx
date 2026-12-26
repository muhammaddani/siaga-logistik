import type { Role } from '@siaga/shared';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { disablePush, enablePush, type PushState, pushState, sendTestPush } from '../lib/push.ts';
import { useMe } from '../lib/store.ts';

/** Kabar yang diterima tiap peran, sama dengan yang dikirim server. */
const EVENTS: Record<Role, string[]> = {
  ADMIN: ['permintaan kritis baru', 'kiriman yang tiba dengan selisih'],
  KOORDINATOR: ['permintaan kritis baru', 'kiriman yang tiba dengan selisih'],
  GUDANG: ['kiriman baru yang harus disiapkan'],
  POSKO: ['kiriman yang berangkat menuju posko'],
};

const EXPLAIN: Record<Exclude<PushState, 'mati' | 'aktif'>, string> = {
  'tidak-didukung':
    'Browser ini tidak mendukung notifikasi. Pakai Chrome atau Edge terbaru, atau pasang aplikasi ini di layar utama.',
  'perlu-dipasang':
    'Di iPhone, pasang aplikasi ini di layar utama dulu (tombol Bagikan, lalu Tambahkan ke Layar Utama), kemudian buka dari sana.',
  diblokir:
    'Notifikasi diblokir untuk situs ini. Izinkan lewat pengaturan situs di browser, lalu muat ulang halaman.',
};

export function PushSettings() {
  const me = useMe();
  const [state, setState] = useState<PushState | null>(null);
  const refresh = useCallback(() => {
    void pushState().then(setState);
  }, []);
  useEffect(refresh, [refresh]);

  const change = useMutation({
    mutationFn: (on: boolean) => (on ? enablePush() : disablePush()),
    onSettled: refresh,
  });
  const test = useMutation({ mutationFn: sendTestPush });

  return (
    <section className="card stack">
      <h2>Notifikasi di HP ini</h2>
      <p>Kabar yang Anda terima: {EVENTS[me.role].join(', ')}.</p>
      {state === null && <p>Memeriksa…</p>}
      {state && state !== 'mati' && state !== 'aktif' && (
        <p className="outcome warning">{EXPLAIN[state]}</p>
      )}
      {state === 'aktif' && (
        <p className="outcome good" role="status">
          Notifikasi aktif di perangkat ini.
        </p>
      )}
      {change.error && (
        <p className="outcome critical" role="alert">
          {change.error.message}
        </p>
      )}
      {test.error && (
        <p className="outcome critical" role="alert">
          {test.error.message}
        </p>
      )}
      {test.data && (
        <p className="outcome good" role="status">
          Notifikasi uji dikirim ke {test.data.devices} perangkat. Bila tidak muncul dalam semenit,
          periksa pengaturan notifikasi HP.
        </p>
      )}
      <div className="actions">
        {state === 'mati' && (
          <button type="button" disabled={change.isPending} onClick={() => change.mutate(true)}>
            {change.isPending ? 'Mengaktifkan…' : 'Aktifkan notifikasi'}
          </button>
        )}
        {state === 'aktif' && (
          <>
            <button type="button" disabled={test.isPending} onClick={() => test.mutate()}>
              {test.isPending ? 'Mengirim…' : 'Kirim notifikasi uji'}
            </button>
            <button
              type="button"
              className="quiet"
              disabled={change.isPending}
              onClick={() => change.mutate(false)}
            >
              Matikan
            </button>
          </>
        )}
      </div>
      <small>
        Perlu sinyal untuk menerima notifikasi. Kabar yang tertunda tetap sampai selama sehari.
      </small>
    </section>
  );
}
