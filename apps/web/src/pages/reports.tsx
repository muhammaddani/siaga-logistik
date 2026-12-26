import type { ReportSummary } from '@siaga/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { formatNumber, today } from '../components/format.ts';
import { Empty, Field, Page, Scroll } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { useMe, useNames } from '../lib/store.ts';

export function ReportsPage() {
  const me = useMe();
  const [from, setFrom] = useState(today(-29));
  const [to, setTo] = useState(today());
  const valid = from !== '' && to !== '' && from <= to;
  const period = `from=${from}&to=${to}`;
  return (
    <Page title="Laporan">
      <section className="card">
        <div className="grid period">
          <Field label="Dari tanggal">
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Sampai tanggal">
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        {valid ? (
          <p className="actions">
            <a
              className="button quiet"
              href={`/api/reports/pergerakan-stok.csv?${period}`}
              download
            >
              Unduh pergerakan stok
            </a>
            <a className="button quiet" href={`/api/reports/pengiriman.csv?${period}`} download>
              Unduh pengiriman
            </a>
          </p>
        ) : (
          <p className="outcome warning">Isi rentang tanggal yang benar.</p>
        )}
        <small>
          Berkas CSV bisa langsung dibuka di Excel.
          {me.locationId !== null && ` Isinya hanya data ${me.locationName}.`}
        </small>
      </section>
      {valid && me.locationId === null && <Summary period={period} />}
    </Page>
  );
}

const hours = (value: number | null) =>
  value === null ? '–' : value < 1 ? '< 1 jam' : `${formatNumber(value)} jam`;

function Summary({ period }: { period: string }) {
  const names = useNames();
  const { data, error } = useQuery({
    queryKey: ['report', period],
    queryFn: () => api<ReportSummary>(`/reports/summary?${period}`),
    refetchInterval: false,
  });
  if (error) return <p className="outcome critical">{error.message}</p>;
  if (!data) return <Empty>Menghitung…</Empty>;
  const { requests, medianHours, items } = data;
  return (
    <>
      <ul className="tiles">
        <Figure label="Permintaan masuk" value={formatNumber(requests.created)} />
        <Figure label="Sudah terpenuhi" value={formatNumber(requests.fulfilled)} />
        <Figure
          label="Permintaan sampai tiba (median)"
          value={hours(medianHours.requestToDelivery)}
        />
        <Figure label="Perjalanan (median)" value={hours(medianHours.dispatchToDelivery)} />
      </ul>
      <section className="card">
        <h2>Arus barang</h2>
        {items.length === 0 ? (
          <Empty>Tidak ada pergerakan pada periode ini.</Empty>
        ) : (
          <Scroll label="Arus barang">
            <table>
              <thead>
                <tr>
                  <th>Barang</th>
                  <th className="num">Masuk gudang</th>
                  <th className="num">Dikirim</th>
                  <th className="num">Tiba</th>
                  <th className="num">Selisih di jalan</th>
                  <th className="num">Dibagikan</th>
                  <th className="num">Dimusnahkan</th>
                  <th className="num">Penyesuaian</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.itemId}>
                    <th scope="row">
                      {names.item(i.itemId)} <small>{names.unit(i.itemId)}</small>
                    </th>
                    <td className="num">{formatNumber(i.received)}</td>
                    <td className="num">{formatNumber(i.dispatched)}</td>
                    <td className="num">{formatNumber(i.delivered)}</td>
                    <td className={i.lostInTransit > 0 ? 'num bad' : 'num'}>
                      {formatNumber(i.lostInTransit)}
                    </td>
                    <td className="num">{formatNumber(i.distributed)}</td>
                    <td className="num">{formatNumber(i.disposed)}</td>
                    <td className="num">{formatNumber(i.adjusted)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        )}
      </section>
    </>
  );
}

const Figure = ({ label, value }: { label: string; value: string }) => (
  <li className="tile">
    <span>{label}</span>
    <strong>{value}</strong>
  </li>
);
