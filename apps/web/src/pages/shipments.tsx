import type { Shipment } from '@siaga/shared';
import { MAX_PHOTOS } from '@siaga/shared/limits';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate, formatDateTime, formatNumber, SHIPMENT_STATUS } from '../components/format.ts';
import {
  AddPhotos,
  PhotoPicker,
  PhotoThumbs,
  photosOf,
  sendPhotos,
  usePhotoPicker,
} from '../components/photos.tsx';
import {
  Badge,
  Empty,
  Expiry,
  Field,
  integer,
  matches,
  Outcome,
  Page,
  SearchBox,
  text,
  useCommand,
} from '../components/ui.tsx';
import { queries, runCommand, useMe, useNames } from '../lib/store.ts';

export function ShipmentsPage() {
  const { data: shipments = [] } = useQuery(queries.shipments);
  const names = useNames();
  const [search, setSearch] = useState('');
  const shown = shipments.filter((s) =>
    matches(
      search,
      `#${s.id}`,
      names.location(s.poskoId),
      names.location(s.warehouseId),
      s.driverName,
      s.vehicle,
      SHIPMENT_STATUS[s.status][0],
      ...s.lines.map((l) => names.item(l.itemId)),
    ),
  );
  const active = shown.filter((s) => s.status === 'DISIAPKAN' || s.status === 'DI_JALAN');
  const done = shown.filter((s) => !active.includes(s));
  return (
    <Page title="Pengiriman">
      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Cari nomor, lokasi, barang, sopir, atau status"
      />
      {active.length === 0 && (
        <Empty>Tidak ada pengiriman berjalan{search && ' yang cocok'}.</Empty>
      )}
      <div className="cards">
        {active.map((s) => (
          <ShipmentCard key={s.id} shipment={s} />
        ))}
      </div>
      {done.length > 0 && <h2 className="divider">Selesai</h2>}
      <div className="cards">
        {done.map((s) => (
          <ShipmentCard key={s.id} shipment={s} />
        ))}
      </div>
    </Page>
  );
}

const lineKey = (l: Shipment['lines'][number]) => `${l.itemId}:${l.expiresOn}`;

function ShipmentCard({ shipment: s }: { shipment: Shipment }) {
  const me = useMe();
  const names = useNames();
  return (
    <article className="card" data-shipment={s.id}>
      <header className="cardhead">
        <h2>
          #{s.id} {names.location(s.poskoId)}
        </h2>
        <Badge value={SHIPMENT_STATUS[s.status]} />
      </header>
      <p className="meta">
        Dari {names.location(s.warehouseId)}, permintaan #{s.requestId}
        {s.dispatchedAt &&
          ` · berangkat ${formatDateTime(s.dispatchedAt)} dengan ${s.vehicle} (${s.driverName})`}
        {s.receivedAt && ` · diterima ${s.receiverName}, ${formatDateTime(s.receivedAt)}`}
      </p>
      <ul className="plain">
        {s.lines.map((l) => (
          <li key={lineKey(l)}>
            {names.item(l.itemId)}{' '}
            <strong>
              {formatNumber(l.quantity)} {names.unit(l.itemId)}
            </strong>{' '}
            <Expiry value={l.expiresOn} />
            {l.received !== null && l.received < l.quantity && (
              <Badge value={[`selisih ${formatNumber(l.quantity - l.received)}`, 'critical']} />
            )}
          </li>
        ))}
      </ul>
      {s.receiptNote && <p className="meta">Catatan: {s.receiptNote}</p>}
      <PhotoThumbs shipment={s} />
      {s.status !== 'DIBATALKAN' && <Link to={`/pengiriman/${s.id}/surat-jalan`}>Surat jalan</Link>}
      {s.status === 'DISIAPKAN' && me.role !== 'POSKO' && <DispatchForm shipment={s} />}
      {s.status === 'DISIAPKAN' && me.locationId === null && <CancelButton shipment={s} />}
      {s.status === 'DI_JALAN' && me.role !== 'GUDANG' && <ReceiveForm shipment={s} />}
      {s.status === 'DI_JALAN' && me.role !== 'POSKO' && (
        <AddPhotos shipment={s} stage="BERANGKAT" />
      )}
      {s.status === 'DITERIMA' && me.role !== 'GUDANG' && <AddPhotos shipment={s} stage="TIBA" />}
    </article>
  );
}

function DispatchForm({ shipment }: { shipment: Shipment }) {
  const me = useMe();
  const photos = usePhotoPicker(MAX_PHOTOS - photosOf(shipment, 'BERANGKAT').length);
  const dispatch = useMutation({
    mutationFn: async (form: FormData) => {
      // Foto lebih dulu: bila sinyal putus, antreannya tetap berurutan dan terkirim semua.
      const results = await sendPhotos(me.id, shipment.id, photos.blobs, 'BERANGKAT');
      results.push(
        await runCommand(me.id, {
          path: `/shipments/${shipment.id}/dispatch`,
          body: { driverName: text(form, 'driverName'), vehicle: text(form, 'vehicle') },
          offlineLabel: `Keberangkatan pengiriman #${shipment.id}`,
        }),
      );
      return results.includes('antre') ? ('antre' as const) : ('terkirim' as const);
    },
    onSuccess: photos.clear,
  });
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        // Dikosongkan juga saat masuk antrean, agar tidak terkirim dua kali.
        dispatch.mutate(new FormData(form), { onSuccess: () => form.reset() });
      }}
    >
      <div className="grid">
        <Field label="Nama sopir">
          <input name="driverName" required maxLength={100} />
        </Field>
        <Field label="Kendaraan">
          <input name="vehicle" required maxLength={50} placeholder="Nomor polisi" />
        </Field>
      </div>
      <PhotoPicker photos={photos} stage="BERANGKAT" />
      <Outcome command={dispatch} success="Barang keluar dari gudang." />
      <button type="submit" disabled={dispatch.isPending || photos.busy}>
        {dispatch.isPending ? 'Mengirim…' : 'Berangkatkan'}
      </button>
    </form>
  );
}
function ReceiveForm({ shipment }: { shipment: Shipment }) {
  const names = useNames();
  const me = useMe();
  const photos = usePhotoPicker(MAX_PHOTOS - photosOf(shipment, 'TIBA').length);
  const receive = useMutation({
    mutationFn: async (form: FormData) => {
      const lines = shipment.lines.map((l) => ({
        itemId: l.itemId,
        expiresOn: l.expiresOn,
        received: integer(form, lineKey(l)),
      }));
      const note = text(form, 'note');
      // Diperiksa di sini juga, agar foto tidak terkirim untuk penerimaan yang pasti ditolak.
      if (lines.some((l, i) => l.received < (shipment.lines[i]?.quantity ?? 0)) && !note) {
        throw new Error('Jelaskan selisih barang di catatan');
      }
      // Foto lebih dulu: bila sinyal putus, antreannya tetap berurutan dan terkirim semua.
      const results = await sendPhotos(me.id, shipment.id, photos.blobs, 'TIBA');
      results.push(
        await runCommand(me.id, {
          path: `/shipments/${shipment.id}/receive`,
          body: { receiverName: text(form, 'receiverName'), note, lines },
          offlineLabel: `Penerimaan pengiriman #${shipment.id}`,
        }),
      );
      return results.includes('antre') ? ('antre' as const) : ('terkirim' as const);
    },
    onSuccess: photos.clear,
  });
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        // Dikosongkan juga saat masuk antrean, agar tidak terkirim dua kali.
        receive.mutate(new FormData(form), { onSuccess: () => form.reset() });
      }}
    >
      <p className="legend">Hitung barang yang benar-benar sampai</p>
      <div className="grid">
        {shipment.lines.map((l) => (
          <Field
            key={lineKey(l)}
            label={`${names.item(l.itemId)} (${names.unit(l.itemId)})`}
            {...(l.expiresOn ? { hint: `Kedaluwarsa ${formatDate(l.expiresOn)}` } : {})}
          >
            <input
              name={lineKey(l)}
              type="number"
              inputMode="numeric"
              min={0}
              max={l.quantity}
              required
              placeholder={`dikirim ${l.quantity}`}
            />
          </Field>
        ))}
        <Field label="Nama penerima">
          <input name="receiverName" required maxLength={100} />
        </Field>
      </div>
      <Field label="Catatan" hint="Wajib diisi bila ada barang yang kurang atau rusak">
        <textarea name="note" rows={2} maxLength={500} />
      </Field>
      <PhotoPicker photos={photos} stage="TIBA" />
      <Outcome command={receive} success="Serah terima dicatat." />
      <button type="submit" disabled={receive.isPending || photos.busy}>
        {receive.isPending ? 'Mengirim…' : 'Konfirmasi diterima'}
      </button>
    </form>
  );
}

function CancelButton({ shipment }: { shipment: Shipment }) {
  const cancel = useCommand();
  return (
    <>
      <Outcome command={cancel} />
      <button
        type="button"
        className="quiet"
        disabled={cancel.isPending}
        onClick={() => {
          if (confirm(`Batalkan pengiriman #${shipment.id}? Stoknya dilepas kembali.`)) {
            cancel.mutate({ path: `/shipments/${shipment.id}/cancel` });
          }
        }}
      >
        Batalkan pengiriman
      </button>
    </>
  );
}
