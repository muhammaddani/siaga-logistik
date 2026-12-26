import { useMutation } from '@tanstack/react-query';
import { Field, text } from '../components/ui.tsx';
import { login } from '../lib/store.ts';

export function LoginPage() {
  const signIn = useMutation({
    mutationFn: (form: FormData) => login(text(form, 'username'), String(form.get('password'))),
  });
  return (
    <main className="login">
      <form
        className="card stack"
        onSubmit={(event) => {
          event.preventDefault();
          signIn.mutate(new FormData(event.currentTarget));
        }}
      >
        <h1>Siaga Logistik</h1>
        <p className="intro">Penyaluran bantuan bencana, dari gudang sampai posko.</p>
        <Field label="Nama pengguna">
          <input name="username" autoComplete="username" autoCapitalize="none" required />
        </Field>
        <Field label="Kata sandi">
          <input name="password" type="password" autoComplete="current-password" required />
        </Field>
        {signIn.error && (
          <p className="outcome critical" role="alert">
            {signIn.error.message}
          </p>
        )}
        <button type="submit" disabled={signIn.isPending}>
          {signIn.isPending ? 'Memeriksa…' : 'Masuk'}
        </button>
      </form>
    </main>
  );
}
