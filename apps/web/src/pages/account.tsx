import type { MessagingStatus } from '@siaga/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PushSettings } from '../components/push.tsx';
import { CommandForm, Field, Page, text } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { disablePush } from '../lib/push.ts';
import { forgetSession, useMe, useOutbox } from '../lib/store.ts';

export function AccountPage() {
  const me = useMe();
  const outbox = useOutbox(me.id);
  const logout = useMutation({
    mutationFn: async () => {
      // HP yang dipakai bergantian tidak boleh terus menerima kabar milik orang sebelumnya.
      await disablePush();
      await api('/auth/logout', { method: 'POST' });
    },
    onSuccess: forgetSession,
  });
  return (
    <Page title="Akun" intro={`Masuk sebagai ${me.name} (${me.username}).`}>
      <div className="cards">
        <section className="card">
          <h2>Ganti kata sandi</h2>
          <CommandForm
            submit="Ganti kata sandi"
            success="Kata sandi diganti. Perangkat lain sudah dikeluarkan."
            build={(form) => ({
              path: '/auth/password',
              body: {
                currentPassword: String(form.get('currentPassword')),
                newPassword: String(form.get('newPassword')),
              },
            })}
          >
            <Field label="Kata sandi saat ini">
              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label="Kata sandi baru" hint="Minimal 10 karakter">
              <input
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={10}
                required
              />
            </Field>
          </CommandForm>
        </section>
        <PushSettings />
        <PhoneSettings />
        <section className="card stack">
          <h2>Keluar</h2>
          <p>Data tersimpan dihapus dari perangkat ini. Perlu sinyal untuk keluar.</p>
          {outbox.length > 0 && (
            <p className="outcome warning">
              Ada {outbox.length} catatan di antrean. Catatan itu tetap tersimpan dan baru dikirim
              setelah Anda masuk lagi di perangkat ini.
            </p>
          )}
          {logout.error && (
            <p className="outcome critical" role="alert">
              {logout.error.message}
            </p>
          )}
          <button type="button" disabled={logout.isPending} onClick={() => logout.mutate()}>
            Keluar
          </button>
        </section>
      </div>
    </Page>
  );
}

const CHANNEL = { WHATSAPP: 'WhatsApp', SMS: 'SMS' } as const;

/** Nomor untuk kabar cadangan. Hanya tampil bila server ini memang mengirim WhatsApp atau SMS. */
function PhoneSettings() {
  const { data } = useQuery({
    queryKey: ['phone'],
    queryFn: () => api<MessagingStatus>('/push/phone'),
  });
  if (!data?.channel) return null;
  const channel = CHANNEL[data.channel];
  return (
    <section className="card">
      <h2>Kabar lewat {channel}</h2>
      <p>
        Bila HP ini belum menerima notifikasi aplikasi, kabar penting dikirim lewat {channel} ke
        nomor berikut. Kabar sejenis digabung agar tidak membanjiri.
      </p>
      <CommandForm
        submit="Simpan nomor"
        success="Nomor tersimpan."
        build={(form) => ({ path: '/push/phone', body: { phone: text(form, 'phone') || null } })}
      >
        <Field label="Nomor HP" hint="Contoh: 0812 3456 7890. Kosongkan untuk berhenti.">
          <input
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={30}
            defaultValue={data.phone ?? ''}
          />
        </Field>
      </CommandForm>
    </section>
  );
}
