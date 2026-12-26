import type { Shipment } from '@siaga/shared';
import { useQuery } from '@tanstack/react-query';
import { formatDateTime, formatNumber, SHIPMENT_STATUS } from '../components/format.ts';
import {
  Badge,
  CommandForm,
  Empty,
  Field,
  integer,
  Outcome,
  Page,
  text,
  useCommand,
} from '../components/ui.tsx';
import { queries, useMe, useNames } from '../lib/store.ts';

export function ShipmentsPage() {
  const { data: shipments = [] } = useQuery(queries.shipments);
  const active = shipments.filter((s) => s.status === 'DISIAPKAN' || s.status === 'DI_JALAN');
  const done = shipments.filter((s) => !active.includes(s));
  return (
    <Page title="Pengiriman">
      {active.length === 0 && <Empty>Tidak ada pengiriman yang sedang berjalan.</Empty>}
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
          <li key={l.itemId}>
            {names.item(l.itemId)}{' '}
            <strong>
              {formatNumber(l.quantity)} {names.unit(l.itemId)}
            </strong>
            {l.received !== null && l.received < l.quantity && (
              <Badge value={[`selisih ${formatNumber(l.quantity - l.received)}`, 'critical']} />
            )}
          </li>
        ))}
      </ul>
      {s.receiptNote && <p className="meta">Catatan: {s.receiptNote}</p>}
      {s.status === 'DISIAPKAN' && me.role !== 'POSKO' && <DispatchForm shipment={s} />}
      {s.status === 'DISIAPKAN' && me.locationId === null && <CancelButton shipment={s} />}
      {s.status === 'DI_JALAN' && me.role !== 'GUDANG' && <ReceiveForm shipment={s} />}
    </article>
  );
}

const DispatchForm = ({ shipment }: { shipment: Shipment }) => (
  <CommandForm
    submit="Berangkatkan"
    success="Barang keluar dari gudang."
    build={(form) => ({
      path: `/shipments/${shipment.id}/dispatch`,
      body: { driverName: text(form, 'driverName'), vehicle: text(form, 'vehicle') },
      offlineLabel: `Keberangkatan pengiriman #${shipment.id}`,
    })}
  >
    <div className="grid">
      <Field label="Nama sopir">
        <input name="driverName" required maxLength={100} />
      </Field>
      <Field label="Kendaraan">
        <input name="vehicle" required maxLength={50} placeholder="Nomor polisi" />
      </Field>
    </div>
  </CommandForm>
);

function ReceiveForm({ shipment }: { shipment: Shipment }) {
  const names = useNames();
  return (
    <CommandForm
      submit="Konfirmasi diterima"
      success="Serah terima dicatat."
      build={(form) => ({
        path: `/shipments/${shipment.id}/receive`,
        body: {
          receiverName: text(form, 'receiverName'),
          note: text(form, 'note'),
          lines: shipment.lines.map((l) => ({
            itemId: l.itemId,
            received: integer(form, `item-${l.itemId}`),
          })),
        },
        offlineLabel: `Penerimaan pengiriman #${shipment.id}`,
      })}
    >
      <p className="legend">Hitung barang yang benar-benar sampai</p>
      <div className="grid">
        {shipment.lines.map((l) => (
          <Field key={l.itemId} label={`${names.item(l.itemId)} (${names.unit(l.itemId)})`}>
            <input
              name={`item-${l.itemId}`}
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
    </CommandForm>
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
