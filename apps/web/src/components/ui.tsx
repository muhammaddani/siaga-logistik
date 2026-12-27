import { useMutation } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { type Command, runCommand, useMe, useNames } from '../lib/store.ts';
import { expiryBadge, formatDate, type Tone, today } from './format.ts';
import { ScanButton } from './scanner.tsx';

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

/** Tabel lebar: bisa digeser dengan jari maupun papan ketik. */
export const Scroll = ({
  label,
  tall = false,
  children,
}: {
  label: string;
  tall?: boolean;
  children: ReactNode;
}) => (
  // biome-ignore lint/a11y/noNoninteractiveTabindex: area gulir harus bisa difokuskan (WCAG 2.1.1)
  <section className={tall ? 'scroll tall' : 'scroll'} aria-label={label} tabIndex={0}>
    {children}
  </section>
);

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
/** Cukup hasil dan galatnya, agar formulir yang mengirim beberapa perintah juga bisa memakainya. */
type CommandState = { error: Error | null; data?: 'terkirim' | 'antre' | undefined };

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
  expiresOn: string;
}
let nextKey = 0;
const blank = (): DraftLine => ({ key: nextKey++, itemId: '', quantity: '', expiresOn: '' });

export function useLines() {
  const [draft, setDraft] = useState([blank()]);
  return {
    draft,
    setDraft,
    reset: () => setDraft([blank()]),
    value: () => draft.map((l) => ({ itemId: Number(l.itemId), quantity: Number(l.quantity) })),
    valueWithExpiry: () =>
      draft.map((l) => ({
        itemId: Number(l.itemId),
        quantity: Number(l.quantity),
        expiresOn: l.expiresOn || null,
      })),
  };
}

export function LinesEditor({
  lines,
  withExpiry = false,
}: {
  lines: ReturnType<typeof useLines>;
  withExpiry?: boolean;
}) {
  const { items } = useNames();
  const legend = useId();
  const { draft, setDraft } = lines;
  const change = (key: number, patch: Partial<DraftLine>) =>
    setDraft(draft.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const needsExpiry = (line: DraftLine) =>
    withExpiry && items.some((i) => String(i.id) === line.itemId && i.tracksExpiry);
  const [scanned, setScanned] = useState('');

  /** Isi baris kosong pertama dengan barang dari kode batang, atau tambah baris baru. */
  const fromBarcode = (code: string) => {
    const item = items.find((i) => i.barcodes.includes(code));
    if (!item) {
      return `Kode ${code} belum terdaftar. Pilih barangnya dari daftar, lalu minta koordinator atau admin menambahkan kode ini di Data induk → Barang.`;
    }
    const id = String(item.id);
    // Barang berkedaluwarsa boleh muncul beberapa kali: satu baris per tanggal.
    const repeatable = withExpiry && item.tracksExpiry;
    if (!repeatable && draft.some((l) => l.itemId === id)) {
      setScanned(`${item.name} sudah ada di daftar. Ubah jumlahnya bila perlu.`);
      return null;
    }
    const empty = draft.find((l) => l.itemId === '');
    setDraft(
      empty
        ? draft.map((l) => (l === empty ? { ...l, itemId: id, expiresOn: '' } : l))
        : [...draft, { ...blank(), itemId: id }],
    );
    setScanned(
      `${item.name} ditambahkan. Isi jumlahnya${repeatable ? ' dan tanggal kedaluwarsanya' : ''}.`,
    );
    return null;
  };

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
            onChange={(e) => change(line.key, { itemId: e.target.value, expiresOn: '' })}
          >
            <option value="">Pilih barang</option>
            {items.map((item) => (
              <option
                key={item.id}
                value={item.id}
                disabled={
                  !(withExpiry && item.tracksExpiry) &&
                  draft.some((l) => l !== line && l.itemId === String(item.id))
                }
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
          {needsExpiry(line) && (
            <label className="expiry">
              <span>Kedaluwarsa</span>
              <input
                required
                type="date"
                min={today(1)}
                value={line.expiresOn}
                onChange={(e) => change(line.key, { expiresOn: e.target.value })}
              />
            </label>
          )}
        </div>
      ))}
      <div className="actions">
        <button type="button" className="quiet" onClick={() => setDraft([...draft, blank()])}>
          + Tambah barang
        </button>
        <ScanButton onCode={fromBarcode} />
      </div>
      {scanned && (
        <p className="outcome" role="status">
          {scanned}
        </p>
      )}
    </fieldset>
  );
}

export function Expiry({ value }: { value: string | null }) {
  if (!value) return null;
  const badge = expiryBadge(value);
  return (
    <span className="expires">
      s.d. {formatDate(value)} {badge && <Badge value={badge} />}
    </span>
  );
}

/** Dialog untuk mengubah satu data. Tombol Esc dan fokus diurus browser. */
export function EditButton({
  label,
  title,
  children,
}: {
  label: string;
  title: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className="quiet" aria-label={title} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <dialog
          aria-label={title}
          ref={(element) => {
            if (element && !element.open) element.showModal();
          }}
          onClose={close}
        >
          <div className="cardhead">
            <h2>{title}</h2>
            <button type="button" className="quiet" onClick={close}>
              Tutup
            </button>
          </div>
          {children(close)}
        </dialog>
      )}
    </>
  );
}

export const SearchBox = ({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) => (
  <input
    type="search"
    className="search"
    aria-label={placeholder}
    placeholder={placeholder}
    value={value}
    onChange={(e) => onChange(e.target.value)}
  />
);

/** Cocok bila semua kata yang diketik ada di salah satu bagian teks. */
export const matches = (query: string, ...parts: (string | number | null)[]) => {
  const haystack = parts.join(' ').toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
};

export const LoadMore = ({
  query,
}: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
}) =>
  query.hasNextPage && (
    <button
      type="button"
      className="quiet"
      disabled={query.isFetchingNextPage}
      onClick={() => query.fetchNextPage()}
    >
      {query.isFetchingNextPage ? 'Memuat…' : 'Muat yang lebih lama'}
    </button>
  );

/** Lokasi tetap untuk petugas, pilihan untuk pusat. */
export function LocationField({ type, name }: { type: 'GUDANG' | 'POSKO'; name: string }) {
  const me = useMe();
  const { activeLocations } = useNames();
  if (me.locationId !== null) return <input type="hidden" name={name} value={me.locationId} />;
  return (
    <Field label={type === 'GUDANG' ? 'Gudang' : 'Posko'}>
      <select name={name} required defaultValue="">
        <option value="">Pilih lokasi</option>
        {activeLocations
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
