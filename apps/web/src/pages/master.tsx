import type { Role, UserAccount } from '@siaga/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Badge,
  CommandForm,
  Field,
  integer,
  Outcome,
  Page,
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
      <div className="cards">
        <LocationForm />
        <ItemForm />
        {me.role === 'ADMIN' && <UserForm />}
      </div>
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

const ItemForm = () => (
  <section className="card">
    <h2>Tambah barang</h2>
    <CommandForm
      submit="Tambah barang"
      success="Barang ditambahkan."
      build={(form) => ({
        path: '/items',
        body: {
          sku: text(form, 'sku').toUpperCase(),
          name: text(form, 'name'),
          unit: text(form, 'unit'),
          perPersonPerDay: text(form, 'need') ? Number(text(form, 'need')) : null,
        },
      })}
    >
      <Field label="Kode" hint="Huruf, angka, dan strip">
        <input name="sku" required pattern="[A-Za-z0-9\-]{2,30}" />
      </Field>
      <Field label="Nama">
        <input name="name" required maxLength={100} />
      </Field>
      <Field label="Satuan">
        <input name="unit" required maxLength={20} placeholder="kg, liter, lembar" />
      </Field>
      <Field label="Kebutuhan per orang per hari" hint="Kosongkan untuk barang tahan lama">
        <input name="need" type="number" step="0.0001" min={0.0001} max={1000} />
      </Field>
    </CommandForm>
  </section>
);

function UserForm() {
  const { locations } = useNames();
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
          },
        })}
      >
        <Field label="Nama">
          <input name="name" required maxLength={100} />
        </Field>
        <Field label="Nama pengguna">
          <input name="username" required autoComplete="off" autoCapitalize="none" />
        </Field>
        <Field label="Kata sandi awal" hint="Minimal 10 karakter">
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
        {field && (
          <Field label="Lokasi tugas">
            <select name="locationId" required defaultValue="">
              <option value="">Pilih lokasi</option>
              {locations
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
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Nama</th>
              <th>Peran</th>
              <th>Lokasi</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <th scope="row">
                  {u.name}
                  <small>{u.username}</small>
                </th>
                <td>{ROLE_LABEL[u.role]}</td>
                <td>{u.locationName ?? '–'}</td>
                <td>
                  <Badge value={u.active ? ['Aktif', 'good'] : ['Nonaktif', 'muted']} />
                </td>
                <td>
                  {u.id !== me.id && (
                    <button
                      type="button"
                      className="quiet"
                      disabled={toggle.isPending}
                      onClick={() => setActive(u)}
                    >
                      {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
