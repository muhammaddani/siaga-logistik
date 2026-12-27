import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { queries, useMe, useNames } from '../lib/store.ts';
import { EXPIRY_WARNING_DAYS, formatDate, formatNumber, type Tone, today } from './format.ts';
import { Badge, Empty } from './ui.tsx';

const HOUR = 3_600_000;
/** Batas wajar sebelum pengiriman dianggap tertahan. */
const DISPATCH_LIMIT_HOURS = 24;
const TRAVEL_LIMIT_HOURS = 48;

interface Task {
  key: string;
  tone: [string, Tone];
  text: string;
  to: string;
}

/** Pekerjaan yang menunggu pengguna ini, dihitung dari data yang sudah ada di perangkat. */
function useTasks(): Task[] {
  const me = useMe();
  const names = useNames();
  const { data: stock = [] } = useQuery(queries.stock);
  const { data: shipments = [] } = useQuery(queries.shipments);
  const { data: requests = [] } = useQuery({ ...queries.requests, enabled: me.role !== 'GUDANG' });
  const { data: storage } = useQuery({ ...queries.storage, enabled: me.role === 'ADMIN' });
  const central = me.locationId === null;
  const age = (iso: string) => (Date.now() - new Date(iso).getTime()) / HOUR;
  const urgent: Task[] = [];
  const later: Task[] = [];

  for (const s of shipments) {
    const route = `Pengiriman #${s.id} ke ${names.location(s.poskoId)}`;
    if (s.status === 'DISIAPKAN' && me.role !== 'POSKO') {
      const late = age(s.createdAt) > DISPATCH_LIMIT_HOURS;
      if (late) {
        urgent.push({
          key: `s${s.id}`,
          tone: ['Terlambat', 'critical'],
          text: `${route} belum berangkat lebih dari ${DISPATCH_LIMIT_HOURS} jam`,
          to: '/pengiriman',
        });
      } else if (!central) {
        later.push({
          key: `s${s.id}`,
          tone: ['Siapkan', 'info'],
          text: `${route} menunggu diberangkatkan`,
          to: '/pengiriman',
        });
      }
    }
    if (s.status === 'DI_JALAN' && s.dispatchedAt) {
      const late = age(s.dispatchedAt) > TRAVEL_LIMIT_HOURS;
      if (late && me.role !== 'POSKO') {
        urgent.push({
          key: `s${s.id}`,
          tone: ['Terlambat', 'critical'],
          text: `${route} belum dikonfirmasi tiba lebih dari ${TRAVEL_LIMIT_HOURS} jam`,
          to: '/pengiriman',
        });
      } else if (me.role === 'POSKO') {
        later.push({
          key: `s${s.id}`,
          tone: ['Terima', 'info'],
          text: `Pengiriman #${s.id} sedang menuju posko ini. Hitung isinya saat tiba`,
          to: '/pengiriman',
        });
      }
    }
  }

  for (const row of stock) {
    const where = central ? ` di ${names.location(row.locationId)}` : '';
    const what = `${names.item(row.itemId)}${where}`;
    for (const batch of row.batches) {
      if (!batch.expiresOn) continue;
      const amount = `${formatNumber(batch.onHand)} ${names.unit(row.itemId)}`;
      const key = `e${row.locationId}:${row.itemId}:${batch.expiresOn}`;
      if (batch.expiresOn <= today()) {
        urgent.push({
          key,
          tone: ['Kedaluwarsa', 'critical'],
          text: `${amount} ${what} harus dipisahkan dan dimusnahkan`,
          to: '/stok',
        });
      } else if (batch.expiresOn <= today(EXPIRY_WARNING_DAYS)) {
        later.push({
          key,
          tone: ['Segera salurkan', 'warning'],
          text: `${amount} ${what} kedaluwarsa ${formatDate(batch.expiresOn)}`,
          to: '/stok',
        });
      }
    }
    if (me.role === 'POSKO' && row.coverageDays !== null && row.coverageDays < 1 && !row.inbound) {
      const asked = requests.some(
        (r) => r.status === 'TERBUKA' && r.lines.some((l) => l.itemId === row.itemId),
      );
      if (!asked) {
        urgent.push({
          key: `c${row.itemId}`,
          tone: ['Genting', 'critical'],
          text: `${what} cukup kurang dari sehari dan belum diminta`,
          to: '/permintaan',
        });
      }
    }
  }

  if (central) {
    const waiting = requests.filter(
      (r) => r.status === 'TERBUKA' && r.lines.some((l) => l.requested > l.inProgress + l.received),
    );
    const critical = waiting.filter((r) => r.urgency === 'KRITIS').length;
    if (waiting.length > 0) {
      (critical > 0 ? urgent : later).unshift({
        key: 'alokasi',
        tone: critical > 0 ? ['Kritis', 'critical'] : ['Alokasikan', 'info'],
        text: `${waiting.length} permintaan belum sepenuhnya dialokasikan${
          critical > 0 ? `, ${critical} di antaranya kritis` : ''
        }`,
        to: '/alokasi',
      });
    }
  }
  if (storage && storage.level !== 'AMAN') {
    (storage.level === 'GENTING' ? urgent : later).unshift({
      key: 'disk',
      tone: storage.level === 'GENTING' ? ['Disk hampir penuh', 'critical'] : ['Disk', 'warning'],
      text:
        storage.daysLeft !== null
          ? `Ruang disk server diperkirakan habis dalam ${formatNumber(storage.daysLeft)} hari. Tambah disk sebelum foto dan catatan tidak bisa disimpan`
          : 'Ruang disk server tinggal sedikit. Tambah disk sebelum foto dan catatan tidak bisa disimpan',
      to: '/',
    });
  }
  return [...urgent, ...later];
}

const SHOWN = 8;

export function Tasks() {
  const tasks = useTasks();
  return (
    <section className="card">
      <h2>Perlu tindakan</h2>
      {tasks.length === 0 ? (
        <Empty>Tidak ada yang menunggu Anda.</Empty>
      ) : (
        <ul className="tasks">
          {tasks.slice(0, SHOWN).map((task) => (
            <li key={task.key}>
              <Badge value={task.tone} />
              <Link to={task.to}>{task.text}</Link>
            </li>
          ))}
        </ul>
      )}
      {tasks.length > SHOWN && <small>dan {tasks.length - SHOWN} lainnya</small>}
    </section>
  );
}
