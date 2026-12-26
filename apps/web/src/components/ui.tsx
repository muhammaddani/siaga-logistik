import { useMutation } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { type Command, runCommand, useMe, useNames } from '../lib/store.ts';
import type { Tone } from './format.ts';

export const Badge = ({ value: [label, tone] }: { value: [string, Tone] }) => (
  <span className={`badge ${tone}`}>{label}</span>
);

export const Page = ({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
}) => (
  <>
    <h1>{title}</h1>
    {intro && <p className="intro">{intro}</p>}
    {children}
  </>
);

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: kontrol selalu dikirim sebagai children
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** Jalankan perintah tulis dan simpan hasilnya untuk ditampilkan oleh `Outcome`. */
export function useCommand() {
  const user = useMe();
  return useMutation({ mutationFn: (command: Command) => runCommand(user.id, command) });
}
type CommandState = ReturnType<typeof useCommand>;

export function Outcome({ command, success }: { command: CommandState; success?: string }) {
  if (command.error) {
    return (
      <p className="outcome critical" role="alert">
        {command.error.message}
      </p>
    );
  }
  if (command.data === 'antre') {
    return (
      <p className="outcome" role="status">
        Tersimpan di perangkat. Akan dikirim otomatis saat ada sinyal.
      </p>
    );
  }
  return command.data && success ? (
    <p className="outcome good" role="status">
      {success}
    </p>
  ) : null;
}

/** Formulir yang membuat satu perintah, mengunci tombol saat mengirim, dan reset bila berhasil. */
export function CommandForm(props: {
  submit: string;
  success: string;
  build: (form: FormData) => Command;
  onDone?: () => void;
  children: ReactNode;
}) {
  const command = useCommand();
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    command.mutate(props.build(new FormData(form)), {
      onSuccess: () => {
        form.reset();
        props.onDone?.();
      },
    });
  };
  return (
    <form onSubmit={onSubmit} className="stack">
      {props.children}
      <Outcome command={command} success={props.success} />
      <button type="submit" disabled={command.isPending}>
        {command.isPending ? 'Mengirim…' : props.submit}
      </button>
    </form>
  );
}

export const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
export const integer = (form: FormData, name: string) => Number(form.get(name));

interface DraftLine {
  key: number;
  itemId: string;
  quantity: string;
}
let nextKey = 0;
const blank = (): DraftLine => ({ key: nextKey++, itemId: '', quantity: '' });

export function useLines() {
  const [draft, setDraft] = useState([blank()]);
  return {
    draft,
    setDraft,
    reset: () => setDraft([blank()]),
    value: () => draft.map((l) => ({ itemId: Number(l.itemId), quantity: Number(l.quantity) })),
  };
}

export function LinesEditor({ lines }: { lines: ReturnType<typeof useLines> }) {
  const { items } = useNames();
  const legend = useId();
  const { draft, setDraft } = lines;
  const change = (key: number, patch: Partial<DraftLine>) =>
    setDraft(draft.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <fieldset className="lines" aria-labelledby={legend}>
      <span id={legend} className="legend">
        Barang
      </span>
      {draft.map((line) => (
        <div className="line" key={line.key}>
          <select
            required
            aria-label="Nama barang"
            value={line.itemId}
            onChange={(e) => change(line.key, { itemId: e.target.value })}
          >
            <option value="">Pilih barang</option>
            {items.map((item) => (
              <option
                key={item.id}
                value={item.id}
                disabled={draft.some((l) => l !== line && l.itemId === String(item.id))}
              >
                {item.name} ({item.unit})
              </option>
            ))}
          </select>
          <input
            required
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            placeholder="Jumlah"
            aria-label="Jumlah"
            value={line.quantity}
            onChange={(e) => change(line.key, { quantity: e.target.value })}
          />
          <button
            type="button"
            className="quiet"
            aria-label="Hapus baris"
            disabled={draft.length === 1}
            onClick={() => setDraft(draft.filter((l) => l !== line))}
          >
            ✕
          </button>
        </div>
      ))}
      <button type="button" className="quiet" onClick={() => setDraft([...draft, blank()])}>
        + Tambah barang
      </button>
    </fieldset>
  );
}

/** Lokasi tetap untuk petugas, pilihan untuk pusat. */
export function LocationField({ type, name }: { type: 'GUDANG' | 'POSKO'; name: string }) {
  const me = useMe();
  const { locations } = useNames();
  if (me.locationId !== null) return <input type="hidden" name={name} value={me.locationId} />;
  return (
    <Field label={type === 'GUDANG' ? 'Gudang' : 'Posko'}>
      <select name={name} required defaultValue="">
        <option value="">Pilih lokasi</option>
        {locations
          .filter((l) => l.type === type)
          .map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
      </select>
    </Field>
  );
}
