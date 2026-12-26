import type { Plan } from '@siaga/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { formatNumber } from '../components/format.ts';
import { Empty, Outcome, Page, Scroll, useCommand } from '../components/ui.tsx';
import { queries, useNames } from '../lib/store.ts';

type Line = Plan['lines'][number];
const keyOf = (l: Line) => `${l.requestId}:${l.warehouseId}:${l.itemId}`;

export function AllocationPage() {
  // Tidak diperbarui otomatis: angka tidak boleh berubah saat koordinator sedang menimbang.
  const {
    data: plan,
    error,
    isFetching,
    refetch,
  } = useQuery({
    ...queries.plan,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
  const [edits, setEdits] = useState<Record<string, number>>({});
  const names = useNames();
  const approve = useCommand();
  const lines = plan?.lines ?? [];
  const quantity = (l: Line) => edits[keyOf(l)] ?? l.quantity;
  const chosen = lines.filter((l) => quantity(l) > 0);
  const valid = chosen.length > 0 && chosen.every((l) => Number.isInteger(quantity(l)));

  return (
    <Page
      title="Alokasi stok"
      intro="Usulan dihitung dari urgensi, sisa hari stok, dan porsi kelompok rentan, lalu diambil dari gudang terdekat. Ubah jumlahnya bila Anda tahu keadaan yang tidak terbaca data. Isi 0 untuk melewati baris."
    >
      <section className="card">
        {error && (
          <p className="outcome critical" role="alert">
            {error.message}
          </p>
        )}
        {lines.length === 0 && !isFetching && (
          <Empty>
            Tidak ada yang bisa dialokasikan: semua kebutuhan sudah diproses atau stok habis.
          </Empty>
        )}
        {lines.length > 0 && (
          <Scroll label="Usulan alokasi">
            <table>
              <thead>
                <tr>
                  <th>Tujuan</th>
                  <th>Barang</th>
                  <th>Dari</th>
                  <th>Prioritas</th>
                  <th className="num">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={keyOf(l)}>
                    <th scope="row">
                      {names.location(l.poskoId)}
                      <small>permintaan #{l.requestId}</small>
                    </th>
                    <td>{names.item(l.itemId)}</td>
                    <td>
                      {names.location(l.warehouseId)}
                      <small>{formatNumber(l.distanceKm)} km garis lurus</small>
                    </td>
                    <td>
                      <strong>{l.score.total}</strong>
                      <small>
                        urgensi {l.score.urgency} + kurang {l.score.shortage} + rentan{' '}
                        {l.score.vulnerable}
                      </small>
                    </td>
                    <td className="num">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        className="qty"
                        aria-label={`Jumlah ${names.item(l.itemId)} untuk ${names.location(l.poskoId)}`}
                        value={quantity(l)}
                        onChange={(e) => setEdits({ ...edits, [keyOf(l)]: Number(e.target.value) })}
                      />{' '}
                      <small>{names.unit(l.itemId)}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        )}
        {plan && plan.unmet.length > 0 && (
          <p className="outcome warning">
            Stok gudang tidak cukup. Masih kurang:{' '}
            {plan.unmet
              .map(
                (u) =>
                  `${names.item(u.itemId)} ${formatNumber(u.quantity)} ${names.unit(u.itemId)}`,
              )
              .join(', ')}
            .
          </p>
        )}
        <Outcome command={approve} success="Alokasi disetujui. Pengiriman sudah masuk ke gudang." />
        <div className="actions">
          <button
            type="button"
            disabled={!valid || approve.isPending || isFetching}
            onClick={() =>
              approve.mutate(
                {
                  path: '/allocation/approve',
                  body: {
                    lines: chosen.map((l) => ({
                      requestId: l.requestId,
                      warehouseId: l.warehouseId,
                      itemId: l.itemId,
                      quantity: quantity(l),
                    })),
                  },
                },
                { onSuccess: () => setEdits({}) },
              )
            }
          >
            Setujui dan kunci stok
          </button>
          <button
            type="button"
            className="quiet"
            disabled={isFetching}
            onClick={() => {
              setEdits({});
              approve.reset();
              void refetch();
            }}
          >
            {isFetching ? 'Menghitung…' : 'Hitung ulang'}
          </button>
        </div>
      </section>
    </Page>
  );
}
