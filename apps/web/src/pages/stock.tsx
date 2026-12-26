import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  formatDate,
  formatDateTime,
  formatNumber,
  MOVEMENT_KIND,
  today,
} from '../components/format.ts';
import {
  CommandForm,
  Empty,
  Expiry,
  Field,
  integer,
  LinesEditor,
  LoadMore,
  LocationField,
  matches,
  Page,
  Scroll,
  SearchBox,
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
          <DisposalForm />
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
  const [search, setSearch] = useState('');
  const central = me.locationId === null;
  const visible = stock.filter(
    (s) =>
      (s.onHand > 0 || s.inbound > 0) &&
      matches(search, names.location(s.locationId), names.item(s.itemId)),
  );
  return (
    <section className="card">
      <h2>Saldo saat ini</h2>
      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder={central ? 'Cari lokasi atau barang' : 'Cari barang'}
      />
      {visible.length === 0 ? (
        <Empty>{search ? 'Tidak ada yang cocok.' : 'Belum ada stok.'}</Empty>
      ) : (
        <Scroll label="Saldo stok">
          <table>
            <thead>
              <tr>
                {central && <th>Lokasi</th>}
                <th>Barang</th>
                <th className="num">Di tangan</th>
                {me.role !== 'POSKO' && <th className="num">Dikunci</th>}
                {me.role !== 'GUDANG' && <th className="num">Akan tiba</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={`${s.locationId}:${s.itemId}`}>
                  {central && <td>{names.location(s.locationId)}</td>}
                  <th scope="row">
                    {names.item(s.itemId)} <small>{names.unit(s.itemId)}</small>
                    {s.batches
                      .filter((b) => b.expiresOn !== null)
                      .map((b) => (
                        <small key={b.expiresOn}>
                          {formatNumber(b.onHand)} <Expiry value={b.expiresOn} />
                        </small>
                      ))}
                  </th>
                  <td className="num">{formatNumber(s.onHand)}</td>
                  {me.role !== 'POSKO' && <td className="num">{formatNumber(s.reserved)}</td>}
                  {me.role !== 'GUDANG' && <td className="num">{formatNumber(s.inbound)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
    </section>
  );
}

function Movements() {
  const history = useInfiniteQuery(queries.movements);
  const movements = history.data?.pages.flat() ?? [];
  const names = useNames();
  const me = useMe();
  return (
    <section className="card">
      <h2>Riwayat pergerakan</h2>
      {movements.length === 0 ? (
        <Empty>Belum ada pergerakan.</Empty>
      ) : (
        <Scroll label="Riwayat pergerakan" tall>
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
                  <td>
                    {names.item(m.itemId)}
                    {m.expiresOn && <small>s.d. {formatDate(m.expiresOn)}</small>}
                  </td>
                  <td className="num">
                    {m.quantity > 0 ? '+' : '−'}
                    {formatNumber(Math.abs(m.quantity))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
      <LoadMore query={history} />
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
            lines: lines.valueWithExpiry(),
          },
          offlineLabel: 'Bantuan masuk',
        })}
      >
        <LocationField type="GUDANG" name="locationId" />
        <Field label="Asal bantuan" hint="Nama lembaga atau sumber anggaran">
          <input name="source" required maxLength={150} />
        </Field>
        <LinesEditor lines={lines} withExpiry />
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

const NEW_BATCH = 'baru';

/** Pilih satu tumpukan: lokasi, barang, dan tanggal kedaluwarsanya. */
function useBatchPicker() {
  const me = useMe();
  const names = useNames();
  const { data: stock = [] } = useQuery(queries.stock);
  const [locationId, setLocationId] = useState(String(me.locationId ?? ''));
  const [itemId, setItemId] = useState('');
  const [batch, setBatch] = useState('');
  const [newDate, setNewDate] = useState('');
  const item = names.items.find((i) => String(i.id) === itemId);
  const batches =
    stock.find((s) => String(s.locationId) === locationId && String(s.itemId) === itemId)
      ?.batches ?? [];
  const expiresOn = item?.tracksExpiry ? (batch === NEW_BATCH ? newDate : batch) : null;
  const selected = batches.find((b) => b.expiresOn === expiresOn);

  const fields = (allowNew: boolean) => (
    <>
      {me.locationId === null && (
        <Field label="Lokasi">
          <select required value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">Pilih lokasi</option>
            {names.activeLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Barang">
        <select
          required
          value={itemId}
          onChange={(e) => {
            setItemId(e.target.value);
            setBatch('');
          }}
        >
          <option value="">Pilih barang</option>
          {names.items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} ({i.unit})
            </option>
          ))}
        </select>
      </Field>
      {item?.tracksExpiry && (
        <Field label="Tanggal kedaluwarsa">
          <select required value={batch} onChange={(e) => setBatch(e.target.value)}>
            <option value="">Pilih tanggal</option>
            {batches.map((b) => (
              <option key={b.expiresOn} value={b.expiresOn ?? ''}>
                {b.expiresOn && formatDate(b.expiresOn)} (tercatat {formatNumber(b.onHand)})
              </option>
            ))}
            {allowNew && <option value={NEW_BATCH}>Tanggal lain…</option>}
          </select>
        </Field>
      )}
      {item?.tracksExpiry && batch === NEW_BATCH && (
        <Field label="Tanggal yang tertera di kemasan">
          <input
            type="date"
            required
            min={today(1)}
            value={newDate}
            onChange={(e) => setNewDate(e.target.value)}
          />
        </Field>
      )}
    </>
  );
  return {
    fields,
    selected,
    value: () => ({ locationId: Number(locationId), itemId: Number(itemId), expiresOn }),
    reset: () => {
      setItemId('');
      setBatch('');
      setNewDate('');
    },
  };
}

function AdjustmentForm() {
  const picker = useBatchPicker();
  return (
    <details className="card">
      <summary>Samakan dengan hitung fisik</summary>
      <CommandForm
        submit="Simpan hasil hitung"
        success="Saldo disesuaikan dan selisihnya dicatat."
        onDone={picker.reset}
        build={(form) => ({
          path: '/stock/adjustments',
          body: {
            ...picker.value(),
            countedQuantity: integer(form, 'countedQuantity'),
            reason: text(form, 'reason'),
          },
        })}
      >
        {picker.fields(true)}
        <Field label="Jumlah hasil hitung">
          <input name="countedQuantity" type="number" min={0} step={1} required />
        </Field>
        <Field label="Alasan">
          <input name="reason" required maxLength={300} placeholder="Contoh: salah catat kemarin" />
        </Field>
      </CommandForm>
    </details>
  );
}

function DisposalForm() {
  const picker = useBatchPicker();
  const free = picker.selected ? picker.selected.onHand - picker.selected.reserved : undefined;
  return (
    <details className="card">
      <summary>Musnahkan barang rusak atau kedaluwarsa</summary>
      <CommandForm
        submit="Catat pemusnahan"
        success="Pemusnahan dicatat dan stok dikurangi."
        onDone={picker.reset}
        build={(form) => ({
          path: '/stock/disposals',
          body: {
            ...picker.value(),
            quantity: integer(form, 'quantity'),
            reason: text(form, 'reason'),
          },
        })}
      >
        {picker.fields(false)}
        <Field
          label="Jumlah dimusnahkan"
          {...(free === undefined ? {} : { hint: `Bisa dimusnahkan: ${formatNumber(free)}` })}
        >
          <input name="quantity" type="number" min={1} max={free} step={1} required />
        </Field>
        <Field label="Alasan">
          <input name="reason" required maxLength={300} placeholder="Contoh: kemasan bocor" />
        </Field>
      </CommandForm>
    </details>
  );
}
