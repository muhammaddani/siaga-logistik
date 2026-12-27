import type { Plan } from '@siaga/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { formatDateTime, formatNumber } from '../components/format.ts';
import {
  Badge,
  CommandForm,
  Empty,
  Field,
  Outcome,
  Page,
  Scroll,
  text,
  useCommand,
} from '../components/ui.tsx';
import { type Approval, approveInBatches } from '../lib/approve.ts';
import { queries, runCommand, useMe, useNames } from '../lib/store.ts';

type Line = Plan['lines'][number];
const keyOf = (l: Line) => `${l.requestId}:${l.warehouseId}:${l.itemId}`;

function useApproval() {
  const me = useMe();
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const mutation = useMutation({
    mutationFn: (lines: Approval[]) =>
      approveInBatches(
        lines,
        (batch) => runCommand(me.id, { path: '/allocation/approve', body: { lines: batch } }),
        (done, total) => setProgress([done, total]),
      ).finally(() => setProgress(null)),
  });
  return { ...mutation, progress };
}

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
  const approve = useApproval();
  const lines = plan?.lines ?? [];
  const quantity = (l: Line) => edits[keyOf(l)] ?? l.quantity;
  const chosen = lines.filter((l) => quantity(l) > 0);
  const valid = chosen.length > 0 && chosen.every((l) => Number.isInteger(quantity(l)));

  return (
    <Page
      title="Alokasi stok"
      intro="Usulan dihitung dari urgensi, sisa hari stok, dan porsi kelompok rentan, lalu diambil dari gudang terdekat yang jalannya bisa dilewati. Ubah jumlahnya bila Anda tahu keadaan yang tidak terbaca data. Isi 0 untuk melewati baris."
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
                      <small>
                        {formatNumber(l.distanceKm)} km {l.byRoad ? 'lewat jalan' : 'garis lurus'}
                      </small>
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
        {plan?.routing === 'PETA_GAGAL' && (
          <p className="outcome warning" role="status">
            Layanan peta tidak terjangkau. Jarak yang belum pernah dihitung memakai garis lurus.
          </p>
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
        {approve.error && (
          <p className="outcome critical" role="alert">
            {approve.error.message}
          </p>
        )}
        {approve.isSuccess && (
          <p className="outcome good" role="status">
            Alokasi disetujui: {formatNumber(approve.data)} baris. Pengiriman sudah masuk ke gudang.
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            disabled={!valid || approve.isPending || isFetching}
            onClick={() =>
              approve.mutate(
                chosen.map((l) => ({
                  requestId: l.requestId,
                  warehouseId: l.warehouseId,
                  itemId: l.itemId,
                  quantity: quantity(l),
                })),
                { onSuccess: () => setEdits({}) },
              )
            }
          >
            {approve.progress
              ? `Menyetujui ${formatNumber(approve.progress[0])} dari ${formatNumber(approve.progress[1])}…`
              : 'Setujui dan kunci stok'}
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
      <Routes />
    </Page>
  );
}

/** Jalan putus dan jarak tempuh nyata. Usulan alokasi langsung memakainya saat dihitung ulang. */
function Routes() {
  const { data: routes = [] } = useQuery(queries.routes);
  const names = useNames();
  const clear = useCommand();
  const [blocked, setBlocked] = useState(true);
  const of = (type: 'GUDANG' | 'POSKO') => names.activeLocations.filter((l) => l.type === type);
  return (
    <section className="card">
      <h2>Kondisi jalan</h2>
      <p>
        Tandai jalan dari gudang ke posko yang putus, atau yang harus memutar jauh. Usulan alokasi
        tidak mengambil dari gudang yang jalannya putus, dan memakai jarak tempuh yang Anda catat
        untuk memilih gudang terdekat. Hapus tandanya saat jalan kembali normal.
      </p>
      {routes.length === 0 ? (
        <Empty>Belum ada jalan yang ditandai. Semua jarak dihitung garis lurus.</Empty>
      ) : (
        <Scroll label="Kondisi jalan">
          <table>
            <thead>
              <tr>
                <th>Rute</th>
                <th>Kondisi</th>
                <th>Catatan</th>
                <th>
                  <span className="hidden">Tindakan</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => (
                <tr key={`${r.warehouseId}:${r.poskoId}`}>
                  <th scope="row">
                    {names.location(r.warehouseId)} → {names.location(r.poskoId)}
                  </th>
                  <td>
                    {r.blocked ? (
                      <Badge value={['Putus', 'critical']} />
                    ) : (
                      <Badge value={[`${formatNumber(r.roadKm ?? 0)} km lewat jalan`, 'warning']} />
                    )}
                  </td>
                  <td>
                    {r.note}
                    <small>
                      {r.updatedByName}, {formatDateTime(r.updatedAt)}
                    </small>
                  </td>
                  <td className="num">
                    <button
                      type="button"
                      className="quiet"
                      disabled={clear.isPending}
                      aria-label={`Jalan ${names.location(r.warehouseId)} ke ${names.location(r.poskoId)} sudah normal`}
                      onClick={() =>
                        clear.mutate({
                          path: '/routes/clear',
                          body: { warehouseId: r.warehouseId, poskoId: r.poskoId },
                        })
                      }
                    >
                      Sudah normal
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
      <Outcome
        command={clear}
        success="Tanda jalan dihapus. Hitung ulang usulan untuk memakainya."
      />
      <h3>Tandai jalan</h3>
      <CommandForm
        submit="Simpan kondisi jalan"
        success="Tersimpan. Hitung ulang usulan untuk memakainya."
        build={(form) => ({
          path: '/routes',
          body: {
            warehouseId: Number(form.get('warehouseId')),
            poskoId: Number(form.get('poskoId')),
            blocked,
            roadKm: blocked ? null : Number(form.get('roadKm')),
            note: text(form, 'note'),
          },
        })}
      >
        <Field label="Dari gudang">
          <select name="warehouseId" required defaultValue="">
            <option value="">Pilih gudang</option>
            {of('GUDANG').map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ke posko">
          <select name="poskoId" required defaultValue="">
            <option value="">Pilih posko</option>
            {of('POSKO').map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="choices">
          <legend>Kondisi</legend>
          <label className="check">
            <input
              type="radio"
              name="kondisi"
              value="putus"
              checked={blocked}
              onChange={() => setBlocked(true)}
            />
            Putus, tidak bisa dilewati
          </label>
          <label className="check">
            <input
              type="radio"
              name="kondisi"
              value="jauh"
              checked={!blocked}
              onChange={() => setBlocked(false)}
            />
            Bisa dilewati, tetapi jaraknya berbeda
          </label>
        </fieldset>
        {!blocked && (
          <Field label="Jarak tempuh (km)" hint="Jarak lewat jalan yang benar-benar dipakai">
            <input
              name="roadKm"
              type="number"
              inputMode="decimal"
              min={0.1}
              max={10000}
              step={0.1}
              required
            />
          </Field>
        )}
        <Field label="Catatan" hint="Misalnya: jembatan Batang Anai putus, sumber BPBD 14.00">
          <input name="note" required maxLength={300} />
        </Field>
      </CommandForm>
    </section>
  );
}
