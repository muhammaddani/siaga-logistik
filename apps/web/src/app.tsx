import type { Role, User } from '@siaga/shared';
import { useIsRestoring, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { formatDateTime } from './components/format.ts';
import { NetworkFailure } from './lib/api.ts';
import { discardOutbox, isSignedOut, queries, syncOutbox, useOutbox } from './lib/store.ts';
import { AccountPage } from './pages/account.tsx';
import { AllocationPage } from './pages/allocation.tsx';
import { AuditPage } from './pages/audit.tsx';
import { LoginPage } from './pages/login.tsx';
import { ManifestPage } from './pages/manifest.tsx';
import { MasterPage } from './pages/master.tsx';
import { OverviewPage } from './pages/overview.tsx';
import { ReportsPage } from './pages/reports.tsx';
import { RequestsPage } from './pages/requests.tsx';
import { ShipmentsPage } from './pages/shipments.tsx';
import { StockPage } from './pages/stock.tsx';

interface Section {
  path: string;
  label: string;
  roles: Role[];
  element: ReactNode;
}

const CENTRAL: Role[] = ['ADMIN', 'KOORDINATOR'];
const EVERYONE: Role[] = [...CENTRAL, 'GUDANG', 'POSKO'];
const SECTIONS: Section[] = [
  { path: '/', label: 'Ringkasan', roles: EVERYONE, element: <OverviewPage /> },
  {
    path: '/permintaan',
    label: 'Permintaan',
    roles: [...CENTRAL, 'POSKO'],
    element: <RequestsPage />,
  },
  { path: '/alokasi', label: 'Alokasi', roles: CENTRAL, element: <AllocationPage /> },
  { path: '/pengiriman', label: 'Pengiriman', roles: EVERYONE, element: <ShipmentsPage /> },
  { path: '/stok', label: 'Stok', roles: EVERYONE, element: <StockPage /> },
  { path: '/laporan', label: 'Laporan', roles: EVERYONE, element: <ReportsPage /> },
  { path: '/data-induk', label: 'Data induk', roles: CENTRAL, element: <MasterPage /> },
  { path: '/audit', label: 'Audit', roles: CENTRAL, element: <AuditPage /> },
  { path: '/akun', label: 'Akun', roles: EVERYONE, element: <AccountPage /> },
];

export function App() {
  const restoring = useIsRestoring();
  const { data: user, error, isPending } = useQuery(queries.me);

  if (isSignedOut(error)) return <LoginPage />;
  if (user) return <Shell user={user} offline={error instanceof NetworkFailure} />;
  if (restoring || isPending) return <p className="splash">Memuat…</p>;
  return <LoginPage />;
}

function Shell({ user, offline }: { user: User; offline: boolean }) {
  const outbox = useOutbox(user.id);
  const waiting = outbox.filter((entry) => !entry.error);
  const hasWaiting = waiting.length > 0;

  useEffect(() => {
    if (!hasWaiting) return;
    const sync = () => void syncOutbox(user.id);
    sync();
    window.addEventListener('online', sync);
    const timer = setInterval(sync, 15_000);
    return () => {
      window.removeEventListener('online', sync);
      clearInterval(timer);
    };
  }, [user.id, hasWaiting]);

  const sections = SECTIONS.filter(
    ({ roles, path }) =>
      roles.includes(user.role) && (!user.mustChangePassword || path === '/akun'),
  );
  return (
    <div className="shell">
      <header className="topbar">
        <strong className="brand">Siaga Logistik</strong>
        <nav aria-label="Menu utama">
          {sections.map((s) => (
            <NavLink key={s.path} to={s.path} end>
              {s.label}
            </NavLink>
          ))}
        </nav>
        <span className="who">
          {user.name}
          <small>{user.locationName ?? user.role.toLowerCase()}</small>
        </span>
      </header>

      {(offline || hasWaiting) && (
        <p className="banner" role="status">
          {offline && 'Tidak ada sinyal. Menampilkan data terakhir yang tersimpan. '}
          {hasWaiting && `${waiting.length} catatan menunggu dikirim.`}
        </p>
      )}
      {user.mustChangePassword && (
        <p className="banner" role="status">
          Kata sandi Anda dibuatkan admin. Ganti dulu di bawah ini sebelum mulai bekerja.
        </p>
      )}
      {outbox
        .filter((entry) => entry.error)
        .map((entry) => (
          <div className="banner danger" role="alert" key={entry.key}>
            <span>
              <strong>{entry.label}</strong> ({formatDateTime(entry.createdAt)}) ditolak server:{' '}
              {entry.error}
            </span>
            <button type="button" className="quiet" onClick={() => discardOutbox(entry.key)}>
              Hapus dari antrean
            </button>
          </div>
        ))}

      <main>
        <Routes>
          {sections.map((s) => (
            <Route key={s.path} path={s.path} element={s.element} />
          ))}
          {!user.mustChangePassword && (
            <Route path="/pengiriman/:id/surat-jalan" element={<ManifestPage />} />
          )}
          <Route
            path="*"
            element={<Navigate to={user.mustChangePassword ? '/akun' : '/'} replace />}
          />
        </Routes>
      </main>
    </div>
  );
}
