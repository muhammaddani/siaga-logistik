import {
  BARCODE_PATTERN,
  type Item,
  type Location,
  type Role,
  type UserAccount,
} from '@siaga/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { formatNumber } from '../components/format.ts';
import { Importer } from '../components/importer.tsx';
import { ScanButton } from '../components/scanner.tsx';
import {
  Badge,
  CommandForm,
  EditButton,
  Field,
  integer,
  matches,
  Outcome,
  Page,
  Scroll,
  SearchBox,
  text,
  useCommand,
} from '../components/ui.tsx';
import { queries, useMe, useNames } from '../lib/store.ts';

const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Admin',
  KOORDINATOR: 'Koordinator',
  GUDANG: 'Petugas gudang',
  POSKO: 'Petugas posko',
};

export function MasterPage() {
  const me = useMe();
  return (
    <Page title="Data induk">
      <Importer />
      <div className="cards">
        <LocationForm />
        <ItemForm />
        {me.role === 'ADMIN' && <UserForm />}
      </div>
      <Locations />
      <Items />
      {me.role === 'ADMIN' && <Users />}
    </Page>
  );
}

function LocationForm() {
  const [type, setType] = useState('POSKO');
  return (
    <section className="card">
      <h2>Tambah lokasi</h2>
      <CommandForm
        submit="Tambah lokasi"
        success="Lokasi ditambahkan."
        onDone={() => setType('POSKO')}
        build={(form) => ({
          path: '/locations',
          body: {
            type,
            name: text(form, 'name'),
            address: text(form, 'address'),
            lat: integer(form, 'lat'),
            lng: integer(form, 'lng'),
            population: integer(form, 'population'),
            vulnerable: integer(form, 'vulnerable'),
          },
        })}
      >
        <Field label="Jenis">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="POSKO">Posko</option>
            <option value="GUDANG">Gudang</option>
          </select>
        </Field>
        <Field label="Nama">
          <input name="name" required maxLength={100} />
        </Field>
        <Field label="Alamat">
          <input name="address" required maxLength={200} />
        </Field>
        <div className="grid">
          <Field label="Lintang">
            <input name="lat" type="number" step="any" min={-90} max={90} required />
          </Field>
          <Field label="Bujur">
            <input name="lng" type="number" step="any" min={-180} max={180} required />
          </Field>
          {type === 'POSKO' && (
            <>
              <Field label="Pengungsi">
                <input name="population" type="number" min={0} required defaultValue={0} />
              </Field>
              <Field label="Kelompok rentan">
                <input name="vulnerable" type="number" min={0} required defaultValue={0} />
              </Field>
            </>
          )}
        </div>
      </CommandForm>
    </section>
  );
}

const itemBody = (form: FormData) => ({
  sku: text(form, 'sku').toUpperCase(),
  name: text(form, 'name'),
  unit: text(form, 'unit'),
  perPersonPerDay: text(form, 'need') ? Number(text(form, 'need')) : null,
  tracksExpiry: form.has('tracksExpiry'),
  barcodes: [
    ...new Set(
      text(form, 'barcodes')
        .split(/[\s,]+/)
        .filter(Boolean),
    ),
  ],
});

/** Kode batang kemasan: diketik dipisah koma, atau dipindai satu per satu. */
function BarcodeField({ item }: { item?: Item }) {
  const { items } = useNames();
  const initial = (item?.barcodes ?? []).join(', ');
  const [value, setValue] = useState(initial);
  // Isian ini dikendalikan React, jadi ikut dikosongkan saat formulirnya direset setelah tersimpan.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const form = input.current?.form;
    const reset = () => setValue(initial);
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, [initial]);
  const add = (code: string) => {
    if (!BARCODE_PATTERN.test(code))
      return `Kode ${code} tidak bisa dipakai: 3–64 karakter tanpa spasi.`;
    const owner = items.find((i) => i.id !== item?.id && i.barcodes.includes(code));
    if (owner) return `Kode ${code} sudah dipakai untuk ${owner.name}.`;
    const codes = value.split(/[\s,]+/).filter(Boolean);
    if (!codes.includes(code)) setValue([...codes, code].join(', '));
    return null;
  };
  return (
    <div className="stack">
      <Field
        label="Kode batang kemasan"
        hint="Tidak wajib. Satu barang boleh punya beberapa kode; pisahkan dengan koma."
      >
        <input
          ref={input}
          name="barcodes"
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </Field>
      <ScanButton label="Pindai untuk menambah kode" onCode={add} />
    </div>
  );
}

const ItemFields = ({ item }: { item?: Item }) => (
  <>
    <Field label="Kode" hint="Huruf, angka, dan strip">
      <input name="sku" required pattern="[A-Za-z0-9\-]{2,30}" defaultValue={item?.sku} />
    </Field>
    <Field label="Nama">
      <input name="name" required maxLength={100} defaultValue={item?.name} />
    </Field>
    <Field label="Satuan" hint="Tidak bisa diubah setelah barang dipakai">
      <input
        name="unit"
        required
        maxLength={20}
        placeholder="kg, liter, lembar"
        defaultValue={item?.unit}
      />
    </Field>
    <Field label="Kebutuhan per orang per hari" hint="Kosongkan untuk barang tahan lama">
      <input
        name="need"
        type="number"
        step="0.0001"
        min={0.0001}
        max={1000}
        defaultValue={item?.perPersonPerDay ?? undefined}
      />
    </Field>
    <label className="check">
      <input name="tracksExpiry" type="checkbox" defaultChecked={item?.tracksExpiry ?? true} />
      Punya tanggal kedaluwarsa
    </label>
    <BarcodeField item={item} />
  </>
);

const ItemForm = () => (
  <section className="card">
    <h2>Tambah barang</h2>
    <CommandForm
      submit="Tambah barang"
      success="Barang ditambahkan."
      build={(form) => ({ path: '/items', body: itemBody(form) })}
    >
      <ItemFields />
    </CommandForm>
  </section>
);

function Items() {
  const { items } = useNames();
  return (
    <section className="card">
      <h2>Daftar barang</h2>
      <Scroll label="Daftar barang" tall>
        <table>
          <thead>
            <tr>
              <th>Barang</th>
              <th>Satuan</th>
              <th className="num">Per orang per hari</th>
              <th>Kedaluwarsa</th>
              <th>
                <span className="hidden">Tindakan</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <th scope="row">
                  {i.name}
                  <small>
                    {i.sku}
                    {i.barcodes.length > 0 && ` · ${i.barcodes.length} kode batang`}
                  </small>
                </th>
                <td>{i.unit}</td>
                <td className="num">{i.perPersonPerDay?.toLocaleString('id-ID') ?? '–'}</td>
                <td>{i.tracksExpiry ? 'Dicatat' : 'Tidak'}</td>
                <td className="num">
                  <EditButton label="Ubah" title={`Ubah ${i.name}`}>
                    {(close) => (
                      <CommandForm
                        submit="Simpan"
                        success="Tersimpan."
                        onDone={close}
                        build={(form) => ({ path: `/items/${i.id}`, body: itemBody(form) })}
                      >
                        <ItemFields item={i} />
                      </CommandForm>
                    )}
                  </EditButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </section>
  );
}

function Locations() {
  const { locations } = useNames();
  const [search, setSearch] = useState('');
  const shown = locations.filter((l) => matches(search, l.name, l.address, l.type));
  return (
    <section className="card">
      <h2>Daftar lokasi</h2>
      <SearchBox value={search} onChange={setSearch} placeholder="Cari nama atau alamat" />
      <Scroll label="Daftar lokasi" tall>
        <table>
          <thead>
            <tr>
              <th>Lokasi</th>
              <th>Jenis</th>
              <th className="num">Pengungsi</th>
              <th>Status</th>
              <th>
                <span className="hidden">Tindakan</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id}>
                <th scope="row">
                  {l.name}
                  <small>{l.address}</small>
                </th>
                <td>{l.type === 'POSKO' ? 'Posko' : 'Gudang'}</td>
                <td className="num">{l.type === 'POSKO' ? formatNumber(l.population) : '–'}</td>
                <td>
                  <Badge value={l.active ? ['Aktif', 'good'] : ['Ditutup', 'muted']} />
                </td>
                <td className="num">
                  <EditButton label="Ubah" title={`Ubah ${l.name}`}>
                    {(close) => <LocationEdit location={l} close={close} />}
                  </EditButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </section>
  );
}

const LocationEdit = ({ location: l, close }: { location: Location; close: () => void }) => (
  <CommandForm
    submit="Simpan"
    success="Tersimpan."
    onDone={close}
    build={(form) => ({
      path: `/locations/${l.id}`,
      body: {
        name: text(form, 'name'),
        address: text(form, 'address'),
        lat: integer(form, 'lat'),
        lng: integer(form, 'lng'),
        active: form.has('active'),
      },
    })}
  >
    <Field label="Nama">
      <input name="name" required maxLength={100} defaultValue={l.name} />
    </Field>
    <Field label="Alamat">
      <input name="address" required maxLength={200} defaultValue={l.address} />
    </Field>
    <div className="grid">
      <Field label="Lintang">
        <input
          name="lat"
          type="number"
          step="any"
          min={-90}
          max={90}
          required
          defaultValue={l.lat}
        />
      </Field>
      <Field label="Bujur">
        <input
          name="lng"
          type="number"
          step="any"
          min={-180}
          max={180}
          required
          defaultValue={l.lng}
        />
      </Field>
    </div>
    <label className="check">
      <input name="active" type="checkbox" defaultChecked={l.active} />
      Lokasi masih aktif
    </label>
    <small>Lokasi bisa ditutup setelah stok, permintaan, dan pengirimannya selesai.</small>
  </CommandForm>
);

function UserForm() {
  const { activeLocations } = useNames();
  const [role, setRole] = useState<Role>('POSKO');
  const field = role === 'GUDANG' || role === 'POSKO';
  return (
    <section className="card">
      <h2>Tambah pengguna</h2>
      <CommandForm
        submit="Tambah pengguna"
        success="Pengguna ditambahkan."
        build={(form) => ({
          path: '/users',
          body: {
            username: text(form, 'username'),
            name: text(form, 'name'),
            password: String(form.get('password')),
            role,
            locationId: field ? integer(form, 'locationId') : null,
            phone: text(form, 'phone') || null,
          },
        })}
      >
        <Field label="Nama">
          <input name="name" required maxLength={100} />
        </Field>
        <Field label="Nama pengguna">
          <input name="username" required autoComplete="off" autoCapitalize="none" />
        </Field>
        <Field
          label="Kata sandi awal"
          hint="Minimal 10 karakter. Pengguna wajib menggantinya saat pertama masuk"
        >
          <input
            name="password"
            type="password"
            minLength={10}
            required
            autoComplete="new-password"
          />
        </Field>
        <Field label="Peran">
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {Object.entries(ROLE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nomor HP" hint="Tidak wajib. Untuk kabar WhatsApp atau SMS">
          <input name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={30} />
        </Field>
        {field && (
          <Field label="Lokasi tugas">
            <select name="locationId" required defaultValue="">
              <option value="">Pilih lokasi</option>
              {activeLocations
                .filter((l) => l.type === role)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
            </select>
          </Field>
        )}
      </CommandForm>
    </section>
  );
}

function Users() {
  const { data: users = [] } = useQuery(queries.users);
  const toggle = useCommand();
  const me = useMe();
  const setActive = (u: UserAccount) =>
    toggle.mutate({ path: `/users/${u.id}/active`, body: { active: !u.active } });
  return (
    <section className="card">
      <h2>Pengguna</h2>
      <Outcome command={toggle} />
      <Scroll label="Daftar pengguna">
        <table>
          <thead>
            <tr>
              <th>Nama</th>
              <th>Peran</th>
              <th>Lokasi</th>
              <th>Status</th>
              <th>
                <span className="hidden">Tindakan</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <th scope="row">
                  {u.name}
                  <small>
                    {u.username}
                    {u.phone && ` · ${u.phone}`}
                  </small>
                </th>
                <td>{ROLE_LABEL[u.role]}</td>
                <td>{u.locationName ?? '–'}</td>
                <td>
                  <Badge value={u.active ? ['Aktif', 'good'] : ['Nonaktif', 'muted']} />
                </td>
                <td>
                  {u.id !== me.id && (
                    <span className="actions">
                      <EditButton label="Reset sandi" title={`Reset sandi ${u.name}`}>
                        {() => (
                          <CommandForm
                            submit="Buat kata sandi baru"
                            success="Kata sandi diganti dan semua perangkat pengguna dikeluarkan. Sampaikan langsung kepada orangnya."
                            build={(form) => ({
                              path: `/users/${u.id}/password`,
                              body: { password: String(form.get('password')) },
                            })}
                          >
                            <Field label="Kata sandi sementara" hint="Minimal 10 karakter">
                              <input
                                name="password"
                                type="password"
                                minLength={10}
                                required
                                autoComplete="new-password"
                              />
                            </Field>
                          </CommandForm>
                        )}
                      </EditButton>
                      <EditButton label="Nomor HP" title={`Nomor HP ${u.name}`}>
                        {(close) => (
                          <CommandForm
                            submit="Simpan nomor"
                            success="Nomor HP tersimpan."
                            onDone={close}
                            build={(form) => ({
                              path: `/users/${u.id}/phone`,
                              body: { phone: text(form, 'phone') || null },
                            })}
                          >
                            <Field label="Nomor HP" hint="Kosongkan untuk menghapus">
                              <input
                                name="phone"
                                type="tel"
                                inputMode="tel"
                                maxLength={30}
                                defaultValue={u.phone ?? ''}
                              />
                            </Field>
                          </CommandForm>
                        )}
                      </EditButton>
                      <button
                        type="button"
                        className="quiet"
                        disabled={toggle.isPending}
                        onClick={() => setActive(u)}
                      >
                        {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
    </section>
  );
}
