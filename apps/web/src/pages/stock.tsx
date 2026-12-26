import { useQuery } from '@tanstack/react-query';
import { formatDateTime, formatNumber, MOVEMENT_KIND } from '../components/format.ts';
import {
  CommandForm,
  Empty,
  Field,
  integer,
  LinesEditor,
  LocationField,
  Page,
  text,
  useLines,
} from '../components/ui.tsx';
import { queries, useMe, useNames } from '../lib/store.ts';

export function StockPage() {
  const me = useMe();
  return (
    <Page title="Stok">
      <div className="columns">
        <div className="stack">
          {me.role === 'POSKO' ? <DistributionForm /> : <ReceiptForm />}
          <AdjustmentForm />
        </div>
        <div className="stack">
          <Balances />
          <Movements />
        </div>
      </div>
    </Page>
  );
}

function Balances() {
  const { data: stock = [] } = useQuery(queries.stock);
  const names = useNames();
  const me = useMe();
  const visible = stock.filter((s) => s.onHand > 0 || s.inbound > 0);
  return (
    <section className="card">
      <h2>Saldo saat ini</h2>
      {visible.length === 0 ? (
        <Empty>Belum ada stok.</Empty>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {me.locationId === null && <th>Lokasi</th>}
                <th>Barang</th>
                <th className="num">Di tangan</th>
                {me.role !== 'POSKO' && <th className="num">Dikunci</th>}
                {me.role !== 'GUDANG' && <th className="num">Akan tiba</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={`${s.locationId}:${s.itemId}`}>
                  {me.locationId === null && <td>{names.location(s.locationId)}</td>}
                  <th scope="row">
                    {names.item(s.itemId)} <small>{names.unit(s.itemId)}</small>
                  </th>
                  <td className="num">{formatNumber(s.onHand)}</td>
                  {me.role !== 'POSKO' && <td className="num">{formatNumber(s.reserved)}</td>}
                  {me.role !== 'GUDANG' && <td className="num">{formatNumber(s.inbound)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Movements() {
  const { data: movements = [] } = useQuery(queries.movements);
  const names = useNames();
  const me = useMe();
  return (
    <section className="card">
      <h2>100 pergerakan terakhir</h2>
      {movements.length === 0 ? (
        <Empty>Belum ada pergerakan.</Empty>
      ) : (
        <div className="scroll tall">
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Kejadian</th>
                <th>Barang</th>
                <th className="num">Jumlah</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <td>
                    {formatDateTime(m.createdAt)}
                    <small>{m.actorName}</small>
                  </td>
                  <td>
                    {MOVEMENT_KIND[m.kind]}
                    <small>
                      {[
                        me.locationId === null && names.location(m.locationId),
                        m.shipmentId && `pengiriman #${m.shipmentId}`,
                        m.note,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </td>
                  <td>{names.item(m.itemId)}</td>
                  <td className="num">
                    {m.quantity > 0 ? '+' : '−'}
                    {formatNumber(Math.abs(m.quantity))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReceiptForm() {
  const lines = useLines();
  return (
    <section className="card">
      <h2>Catat bantuan masuk</h2>
      <CommandForm
        submit="Simpan bantuan masuk"
        success="Stok gudang bertambah."
        onDone={lines.reset}
        build={(form) => ({
          path: '/stock/receipts',
          body: {
            locationId: integer(form, 'locationId'),
            source: text(form, 'source'),
            note: text(form, 'note'),
            lines: lines.value(),
          },
          offlineLabel: 'Bantuan masuk',
        })}
      >
        <LocationField type="GUDANG" name="locationId" />
        <Field label="Asal bantuan" hint="Nama lembaga atau sumber anggaran">
          <input name="source" required maxLength={150} />
        </Field>
        <LinesEditor lines={lines} />
        <Field label="Catatan">
          <input name="note" maxLength={500} />
        </Field>
      </CommandForm>
    </section>
  );
}

function DistributionForm() {
  const lines = useLines();
  return (
    <section className="card">
      <h2>Catat pembagian ke pengungsi</h2>
      <CommandForm
        submit="Simpan pembagian"
        success="Pembagian dicatat."
        onDone={lines.reset}
        build={(form) => ({
          path: '/stock/distributions',
          body: {
            locationId: integer(form, 'locationId'),
            note: text(form, 'note'),
            lines: lines.value(),
          },
          offlineLabel: 'Pembagian barang',
        })}
      >
        <LocationField type="POSKO" name="locationId" />
        <LinesEditor lines={lines} />
        <Field label="Catatan">
          <input name="note" maxLength={500} placeholder="Contoh: makan siang tenda A" />
        </Field>
      </CommandForm>
    </section>
  );
}

function AdjustmentForm() {
  const me = useMe();
  const { items, locations } = useNames();
  return (
    <details className="card">
      <summary>Samakan dengan hitung fisik</summary>
      <CommandForm
        submit="Simpan hasil hitung"
        success="Saldo disesuaikan dan selisihnya dicatat."
        build={(form) => ({
          path: '/stock/adjustments',
          body: {
            locationId: integer(form, 'locationId'),
            itemId: integer(form, 'itemId'),
            countedQuantity: integer(form, 'countedQuantity'),
            reason: text(form, 'reason'),
          },
        })}
      >
        {me.locationId !== null ? (
          <input type="hidden" name="locationId" value={me.locationId} />
        ) : (
          <Field label="Lokasi">
            <select name="locationId" required defaultValue="">
              <option value="">Pilih lokasi</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Barang">
          <select name="itemId" required defaultValue="">
            <option value="">Pilih barang</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.unit})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Jumlah hasil hitung">
          <input name="countedQuantity" type="number" min={0} step={1} required />
        </Field>
        <Field label="Alasan">
          <input name="reason" required maxLength={300} placeholder="Contoh: 4 karung basah" />
        </Field>
      </CommandForm>
    </details>
  );
}
