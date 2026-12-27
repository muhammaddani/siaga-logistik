import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { coverageTone, formatBytes, formatNumber } from '../components/format.ts';
import { Tasks } from '../components/tasks.tsx';
import { Badge, CommandForm, Empty, Field, integer, Page, Scroll } from '../components/ui.tsx';
import { queries, useMe, useNames } from '../lib/store.ts';

export function OverviewPage() {
  const me = useMe();
  const { data: shipments = [] } = useQuery(queries.shipments);
  const { data: requests = [] } = useQuery({ ...queries.requests, enabled: me.role !== 'GUDANG' });
  const count = (status: string) => shipments.filter((s) => s.status === status).length;
  const discrepancies = shipments.filter((s) =>
    s.lines.some((l) => l.received !== null && l.received < l.quantity),
  ).length;

  return (
    <Page title={me.locationName ?? 'Ringkasan seluruh lokasi'}>
      <ul className="tiles">
        {me.role !== 'GUDANG' && (
          <Tile
            to="/permintaan"
            label="Permintaan terbuka"
            value={requests.filter((r) => r.status === 'TERBUKA').length}
          />
        )}
        <Tile to="/pengiriman" label="Menunggu berangkat" value={count('DISIAPKAN')} />
        <Tile to="/pengiriman" label="Di jalan" value={count('DI_JALAN')} />
        <Tile to="/pengiriman" label="Tiba dengan selisih" value={discrepancies} />
      </ul>
      <Tasks />
      {me.role !== 'GUDANG' && <Coverage />}
      {me.role === 'POSKO' && <PopulationForm />}
      {me.role === 'ADMIN' && <Storage />}
    </Page>
  );
}

const Tile = ({ to, label, value }: { to: string; label: string; value: number }) => (
  <li>
    <Link to={to} className="tile">
      <span>{label}</span>
      <strong>{formatNumber(value)}</strong>
    </Link>
  </li>
);

function Coverage() {
  const { data: stock = [] } = useQuery(queries.stock);
  const names = useNames();
  const single = useMe().locationId !== null;
  const staples = names.items.filter((i) => i.perPersonPerDay !== null);
  const cells = new Map(
    stock.flatMap((s) =>
      s.coverageDays === null ? [] : [[`${s.locationId}:${s.itemId}`, s.coverageDays] as const],
    ),
  );
  const worst = (id: number) =>
    Math.min(...staples.map((i) => cells.get(`${id}:${i.id}`) ?? Number.POSITIVE_INFINITY));
  const poskos = names.locations
    .filter((l) => l.type === 'POSKO' && staples.some((i) => cells.has(`${l.id}:${i.id}`)))
    .sort((a, b) => worst(a.id) - worst(b.id));

  return (
    <section className="card">
      <h2>Ketahanan stok</h2>
      <p className="intro">
        Berapa hari stok di tangan cukup untuk pengungsi saat ini.
        {!single && ' Yang paling genting di atas.'} Kiriman yang belum tiba dan barang kedaluwarsa
        tidak dihitung.
      </p>
      {poskos.length === 0 ? (
        <Empty>Belum ada posko dengan jumlah pengungsi.</Empty>
      ) : (
        <Scroll label="Ketahanan stok">
          <table>
            <thead>
              <tr>
                {!single && <th>Posko</th>}
                <th className="num">Pengungsi</th>
                {staples.map((i) => (
                  <th key={i.id}>{i.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {poskos.map((p) => (
                <tr key={p.id}>
                  {!single && <th scope="row">{p.name}</th>}
                  <td className="num">
                    {formatNumber(p.population)}
                    <small>{formatNumber(p.vulnerable)} rentan</small>
                  </td>
                  {staples.map((i) => (
                    <td key={i.id}>
                      <Days value={cells.get(`${p.id}:${i.id}`)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
    </section>
  );
}

function Days({ value }: { value: number | undefined }) {
  if (value === undefined) return '–';
  return (
    <span className="days">
      <strong>{formatNumber(value)} hari</strong>
      <Badge value={coverageTone(value)} />
    </span>
  );
}

function PopulationForm() {
  const me = useMe();
  const { locations } = useNames();
  const posko = locations.find((l) => l.id === me.locationId);
  if (!posko) return null;
  return (
    <section className="card narrow" key={`${posko.population}:${posko.vulnerable}`}>
      <h2>Perbarui jumlah pengungsi</h2>
      <CommandForm
        submit="Simpan jumlah"
        success="Jumlah pengungsi diperbarui."
        build={(form) => ({
          path: `/locations/${posko.id}/population`,
          body: {
            population: integer(form, 'population'),
            vulnerable: integer(form, 'vulnerable'),
          },
          offlineLabel: 'Jumlah pengungsi',
        })}
      >
        <div className="grid">
          <Field label="Total pengungsi">
            <input
              name="population"
              type="number"
              min={0}
              required
              defaultValue={posko.population}
            />
          </Field>
          <Field label="Kelompok rentan" hint="Balita, ibu hamil, lansia, penyandang disabilitas">
            <input
              name="vulnerable"
              type="number"
              min={0}
              required
              defaultValue={posko.vulnerable}
            />
          </Field>
        </div>
      </CommandForm>
    </section>
  );
}

const STORAGE_TONE = {
  AMAN: ['Aman', 'good'],
  PERHATIAN: ['Perlu diperhatikan', 'warning'],
  GENTING: ['Genting', 'critical'],
} as const;

/** Untuk admin: foto bukti paling cepat menghabiskan disk server. */
function Storage() {
  const { data: s } = useQuery(queries.storage);
  if (!s) return null;
  const used = s.diskTotalBytes !== null && s.diskFreeBytes !== null;
  return (
    <section className="card">
      <div className="cardhead">
        <h2>Ruang penyimpanan server</h2>
        <Badge value={[...STORAGE_TONE[s.level]]} />
      </div>
      <dl className="facts">
        <dt>Database</dt>
        <dd>{formatBytes(s.databaseBytes)}</dd>
        <dt>Foto bukti</dt>
        <dd>
          {formatNumber(s.photoCount)} foto, {formatBytes(s.photoBytes)}
          <small>bertambah sekitar {formatBytes(s.photoBytesPerDay)} sehari</small>
        </dd>
        <dt>Sisa disk</dt>
        <dd>
          {used
            ? `${formatBytes(s.diskFreeBytes ?? 0)} dari ${formatBytes(s.diskTotalBytes ?? 0)}`
            : 'Tidak terbaca'}
          {s.daysLeft !== null && (
            <small>
              {s.daysLeft > 3650
                ? 'cukup untuk lebih dari 10 tahun pada laju sekarang'
                : `cukup untuk sekitar ${formatNumber(s.daysLeft)} hari lagi pada laju sekarang`}
            </small>
          )}
        </dd>
      </dl>
      {s.level !== 'AMAN' && (
        <p className={`outcome ${s.level === 'GENTING' ? 'critical' : 'warning'}`} role="alert">
          Tambah ruang disk server, atau pindahkan cadangan lama ke tempat lain. Bila disk penuh,
          catatan baru dan foto bukti tidak bisa disimpan. Lihat panduan pemasangan, bagian ruang
          disk.
        </p>
      )}
    </section>
  );
}
