import { IMPORT_MAX_ROWS, type ImportKind, type ImportResult } from '@siaga/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api.ts';
import { download, IMPORT_COLUMNS, readImport, templateCsv } from '../lib/csv.ts';
import { refreshData, useMe } from '../lib/store.ts';
import { formatNumber } from './format.ts';
import { Field, Scroll } from './ui.tsx';

const KINDS: Record<ImportKind, { label: string; after: string }> = {
  lokasi: { label: 'Lokasi (gudang dan posko)', after: 'Impor barang, lalu stok awal.' },
  barang: { label: 'Barang', after: 'Impor stok awal setelah ini.' },
  stok: { label: 'Stok awal', after: 'Stok sudah bisa dialokasikan.' },
  pengguna: { label: 'Pengguna', after: 'Bagikan kata sandi awal langsung kepada setiap orang.' },
};

const SHOWN_ERRORS = 20;

/**
 * Impor dari CSV: dibaca di perangkat, diperiksa server baris demi baris, lalu disimpan sekaligus.
 * Satu baris salah membatalkan semuanya, agar berkas bisa diperbaiki dan diimpor ulang utuh.
 */
export function Importer() {
  const me = useMe();
  const [kind, setKind] = useState<ImportKind>('lokasi');
  const [file, setFile] = useState<{ name: string; rows: Record<string, unknown>[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const send = (check: boolean, rows: Record<string, unknown>[]) =>
    api<ImportResult>(`/import/${kind}`, {
      method: 'POST',
      body: { check, rows },
      ...(check ? {} : { key: crypto.randomUUID() }),
    });
  const check = useMutation({ mutationFn: (rows: Record<string, unknown>[]) => send(true, rows) });
  const save = useMutation({
    mutationFn: (rows: Record<string, unknown>[]) => send(false, rows),
    onSuccess: (result) => {
      if (result.saved) void refreshData();
    },
  });
  const kinds = (Object.keys(KINDS) as ImportKind[]).filter(
    (k) => k !== 'pengguna' || me.role === 'ADMIN',
  );
  const reset = () => {
    setFile(null);
    setProblem(null);
    check.reset();
    save.reset();
  };

  const choose = async (picked: File | undefined) => {
    reset();
    if (!picked) return;
    const parsed = readImport(kind, await picked.text());
    if (parsed.missing.length > 0) {
      setProblem(
        `Kolom ${parsed.missing.join(', ')} tidak ditemukan. Pakai judul kolom seperti di berkas contoh.`,
      );
      return;
    }
    if (parsed.rows.length === 0) return setProblem('Berkas tidak berisi baris data.');
    if (parsed.rows.length > IMPORT_MAX_ROWS) {
      return setProblem(
        `Paling banyak ${formatNumber(IMPORT_MAX_ROWS)} baris sekali impor. Pecah berkasnya.`,
      );
    }
    setFile({ name: picked.name, rows: parsed.rows });
    check.mutate(parsed.rows);
  };

  const result = save.data ?? check.data;
  const columns = IMPORT_COLUMNS[kind];
  return (
    <section className="card">
      <h2>Impor dari Excel</h2>
      <p>
        Isi banyak data sekaligus dari Excel atau Google Sheets. Simpan lembarnya sebagai CSV, lalu
        pilih berkasnya. Semua baris diperiksa dulu; kalau ada yang salah, tidak ada yang disimpan
        dan barisnya disebutkan.
      </p>
      <Field label="Jenis data" hint="Urutan yang dianjurkan: lokasi, barang, stok awal, pengguna">
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as ImportKind);
            reset();
          }}
        >
          {kinds.map((k) => (
            <option key={k} value={k}>
              {KINDS[k].label}
            </option>
          ))}
        </select>
      </Field>
      <details>
        <summary>Kolom yang dibutuhkan</summary>
        <ul>
          {columns.map((c) => (
            <li key={c.header}>
              <code>{c.header}</code>
              {c.hint && `: ${c.hint}`}
            </li>
          ))}
        </ul>
      </details>
      <div className="actions">
        <button
          type="button"
          className="quiet"
          onClick={() => download(`contoh-impor-${kind}.csv`, templateCsv(kind))}
        >
          Unduh berkas contoh
        </button>
      </div>
      <Field label="Berkas CSV">
        <input
          key={kind}
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => void choose(e.currentTarget.files?.[0])}
        />
      </Field>
      {problem && (
        <p className="outcome critical" role="alert">
          {problem}
        </p>
      )}
      {(check.error ?? save.error) && (
        <p className="outcome critical" role="alert">
          {(check.error ?? save.error)?.message}
        </p>
      )}
      {check.isPending && (
        <p role="status">Memeriksa {formatNumber(file?.rows.length ?? 0)} baris…</p>
      )}
      {file && result && !result.saved && result.errors.length === 0 && (
        <>
          <p className="outcome good" role="status">
            {formatNumber(result.count)} baris dari {file.name} siap disimpan.
          </p>
          <Preview rows={file.rows} kind={kind} />
          <button type="button" disabled={save.isPending} onClick={() => save.mutate(file.rows)}>
            {save.isPending ? 'Menyimpan…' : `Simpan ${formatNumber(result.count)} baris`}
          </button>
        </>
      )}
      {result && result.errors.length > 0 && (
        <div className="outcome critical" role="alert">
          <p>
            Tidak ada yang disimpan. Perbaiki {result.errors.length >= 200 ? 'setidaknya ' : ''}
            {formatNumber(result.errors.length)} kesalahan berikut di Excel, simpan lagi sebagai
            CSV, lalu pilih ulang berkasnya:
          </p>
          <ul>
            {result.errors.slice(0, SHOWN_ERRORS).map((e) => (
              <li key={`${e.row}:${e.message}`}>
                Baris {e.row}: {e.message}
              </li>
            ))}
          </ul>
          {result.errors.length > SHOWN_ERRORS && (
            <p>dan {formatNumber(result.errors.length - SHOWN_ERRORS)} lainnya.</p>
          )}
        </div>
      )}
      {save.data?.saved && (
        <div className="outcome good" role="status">
          <p>
            {formatNumber(save.data.count)} baris tersimpan. {KINDS[kind].after}
          </p>
          {save.data.passwords && (
            <>
              <p>
                <strong>Unduh kata sandi awal sekarang.</strong> Daftar ini hanya muncul sekali dan
                tidak disimpan di server. Setiap orang wajib menggantinya saat pertama masuk.
              </p>
              <button
                type="button"
                onClick={() =>
                  download(
                    'kata-sandi-awal.csv',
                    `﻿nama_pengguna;kata_sandi_awal\r\n${(save.data.passwords ?? [])
                      .map((p) => `${p.username};${p.password}`)
                      .join('\r\n')}\r\n`,
                  )
                }
              >
                Unduh kata sandi awal
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function Preview({ rows, kind }: { rows: Record<string, unknown>[]; kind: ImportKind }) {
  const columns = IMPORT_COLUMNS[kind];
  const show = (value: unknown) =>
    Array.isArray(value)
      ? value.join(' ')
      : value === null || value === undefined
        ? '–'
        : String(value);
  return (
    <Scroll label="Pratinjau impor">
      <table>
        <thead>
          <tr>
            <th>Baris</th>
            {columns.map((c) => (
              <th key={c.header}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 5).map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: baris pratinjau tidak berubah urutan
            <tr key={index}>
              <td>{index + 2}</td>
              {columns.map((c) => (
                <td key={c.header}>{show(row[c.field])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 5 && <small>dan {formatNumber(rows.length - 5)} baris lainnya</small>}
    </Scroll>
  );
}
