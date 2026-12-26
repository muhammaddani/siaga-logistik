import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { formatDate, formatDateTime, formatNumber } from '../components/format.ts';
import { photosOf } from '../components/photos.tsx';
import { Empty } from '../components/ui.tsx';
import { queries, useNames } from '../lib/store.ts';

/** Surat jalan, dan setelah barang tiba, berita acara serah terima. Memakai data tersimpan. */
export function ManifestPage() {
  const id = Number(useParams().id);
  const { data: shipments, isPending } = useQuery(queries.shipments);
  const names = useNames();
  const s = shipments?.find((shipment) => shipment.id === id);
  if (!s) return <Empty>{isPending ? 'Memuat…' : 'Pengiriman tidak ditemukan.'}</Empty>;

  const arrived = s.status === 'DITERIMA';
  const from = names.locations.find((l) => l.id === s.warehouseId);
  const to = names.locations.find((l) => l.id === s.poskoId);
  return (
    <>
      <div className="actions noprint">
        <button type="button" onClick={() => window.print()}>
          Cetak
        </button>
        <Link to="/pengiriman">Kembali ke pengiriman</Link>
      </div>
      <article className="paper">
        <header>
          <h1>{arrived ? 'Berita Acara Serah Terima' : 'Surat Jalan'}</h1>
          <p>
            Nomor <strong>SJ-{String(s.id).padStart(6, '0')}</strong>
            <br />
            Permintaan #{s.requestId}
          </p>
        </header>
        <dl>
          <dt>Dari</dt>
          <dd>
            {from?.name}, {from?.address}
          </dd>
          <dt>Kepada</dt>
          <dd>
            {to?.name}, {to?.address}
          </dd>
          <dt>Berangkat</dt>
          <dd>{s.dispatchedAt ? formatDateTime(s.dispatchedAt) : '……………………'}</dd>
          <dt>Kendaraan</dt>
          <dd>{s.vehicle ?? '……………………'}</dd>
          {arrived && s.receivedAt && (
            <>
              <dt>Tiba</dt>
              <dd>{formatDateTime(s.receivedAt)}</dd>
            </>
          )}
        </dl>
        <table>
          <thead>
            <tr>
              <th>No.</th>
              <th>Barang</th>
              <th>Kedaluwarsa</th>
              <th className="num">Dikirim</th>
              <th className="num">Diterima</th>
              <th>Satuan</th>
            </tr>
          </thead>
          <tbody>
            {s.lines.map((l, index) => (
              <tr key={`${l.itemId}:${l.expiresOn}`}>
                <td>{index + 1}</td>
                <td>{names.item(l.itemId)}</td>
                <td>{l.expiresOn ? formatDate(l.expiresOn) : '–'}</td>
                <td className="num">{formatNumber(l.quantity)}</td>
                <td className="num">{l.received === null ? '' : formatNumber(l.received)}</td>
                <td>{names.unit(l.itemId)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>Catatan: {s.receiptNote || '……………………………………………………………'}</p>
        <div className="signatures">
          <Signature party="Petugas gudang" />
          <Signature party="Sopir" name={s.driverName} />
          <Signature party="Penerima" name={s.receiverName} />
        </div>
        {(s.photos ?? []).length > 0 && (
          <section className="evidence">
            <h2>Lampiran: foto bukti</h2>
            {(
              [
                ['BERANGKAT', 'Saat berangkat dari gudang', 'berangkat'],
                ['TIBA', 'Saat tiba di posko', 'tiba'],
              ] as const
            ).map(([stage, heading, word]) => {
              const photos = photosOf(s, stage);
              if (photos.length === 0) return null;
              return (
                <div key={stage}>
                  <h3>{heading}</h3>
                  <div>
                    {photos.map((p, index) => (
                      <figure key={p.id}>
                        <img
                          src={`/api/photos/${p.id}`}
                          alt={`Foto ${word} ${index + 1} pengiriman SJ-${String(s.id).padStart(6, '0')}`}
                        />
                        <figcaption>
                          Foto {word} {index + 1}, {p.uploadedByName}, {formatDateTime(p.createdAt)}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </article>
    </>
  );
}

const Signature = ({ party, name }: { party: string; name?: string | null }) => (
  <div>
    <span>{party}</span>
    <span className="sign">{name ?? ''}</span>
  </div>
);
