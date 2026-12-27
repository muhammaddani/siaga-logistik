import { type AuditVerification, type SealCheck, sealOf } from '@siaga/shared';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { formatDateTime, formatNumber } from '../components/format.ts';
import { Field, LoadMore, Page, Scroll } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { queries } from '../lib/store.ts';

const sentence = (action: string) =>
  action.charAt(0) + action.slice(1).toLowerCase().replaceAll('_', ' ');

export function AuditPage() {
  const history = useInfiniteQuery(queries.audit);
  const entries = history.data?.pages.flat() ?? [];
  const verify = useMutation({ mutationFn: () => api<AuditVerification>('/audit/verify') });
  const result = verify.data;
  return (
    <Page
      title="Jejak audit"
      intro="Setiap catatan mengunci catatan sebelumnya dengan hash. Bila ada yang diubah atau dihapus di tengah, pemeriksaan akan menunjukkan letaknya."
    >
      {result?.valid && result.headId !== null && result.headHash !== null && (
        <Seal checked={result.checked} seal={sealOf(result.headId, result.headHash)} />
      )}
      <SealCheckForm />
      <section className="card noprint">
        <div className="actions">
          <button type="button" disabled={verify.isPending} onClick={() => verify.mutate()}>
            {verify.isPending ? 'Memeriksa…' : 'Periksa keutuhan'}
          </button>
        </div>
        {verify.error && (
          <p className="outcome critical" role="alert">
            {verify.error.message}
          </p>
        )}
        {result?.valid && (
          <p className="outcome good" role="status">
            Utuh: {formatNumber(result.checked)} catatan diperiksa.
            {result.headId === null && ' Belum ada catatan.'}
          </p>
        )}
        {result && !result.valid && (
          <p className="outcome critical" role="alert">
            Rantai rusak pada catatan #{result.brokenAt}. Jangan ubah database; segera selidiki.
          </p>
        )}
        <Scroll label="Jejak audit">
          <table>
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Kejadian</th>
                <th>Rincian</th>
                <th>Hash</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>
                    {formatDateTime(e.createdAt)}
                    <small>{e.actorName}</small>
                  </td>
                  <td>
                    {sentence(e.action)}
                    <small>
                      {e.entity} #{e.entityId}
                    </small>
                  </td>
                  <td>
                    <details>
                      <summary>Lihat</summary>
                      <pre>{JSON.stringify(e.detail, null, 2)}</pre>
                    </details>
                  </td>
                  <td>
                    <code title={e.hash}>{e.hash.slice(0, 10)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
        <LoadMore query={history} />
      </section>
    </Page>
  );
}

/**
 * Kode penutup dicatat di luar sistem (dicetak, ditulis di buku harian posko, atau difoto).
 * Pemegang akses database bisa menulis ulang seluruh rantai, tetapi tidak bisa mengubah kertas.
 */
function Seal({ seal, checked }: { seal: string; checked: number }) {
  const now = formatDateTime(new Date().toISOString());
  return (
    <section className="card">
      <h2>Kode penutup jejak audit</h2>
      <p className="seal">
        <code>{seal}</code>
      </p>
      <p>
        Diperiksa {now}: {formatNumber(checked)} catatan utuh. Catat kode ini di luar aplikasi,
        misalnya dicetak dan disimpan bersama arsip, ditulis di buku harian, atau dikirim ke
        pimpinan. Lakukan setiap hari. Kelak, cocokkan kode lama di bawah: bila catatan dihapus atau
        ditulis ulang, kodenya tidak akan cocok.
      </p>
      <p className="seal-sign">Dicatat oleh: ______________________ Tanda tangan: ______________</p>
      <div className="actions noprint">
        <button type="button" onClick={() => window.print()}>
          Cetak kode penutup
        </button>
      </div>
    </section>
  );
}

function SealCheckForm() {
  const [seal, setSeal] = useState('');
  const check = useMutation({
    mutationFn: (value: string) =>
      api<SealCheck>('/audit/seal-check', { method: 'POST', body: { seal: value } }),
  });
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    check.mutate(seal);
  };
  const tone =
    check.data?.status === 'COCOK'
      ? 'good'
      : check.data?.status === 'TIDAK_TERBACA'
        ? 'warning'
        : 'critical';
  return (
    <section className="card noprint">
      <h2>Cocokkan kode penutup lama</h2>
      <form onSubmit={onSubmit} className="stack">
        <Field label="Kode penutup" hint="Contoh: 1234-ab12 cd34 ef56 7890">
          <input
            required
            autoComplete="off"
            value={seal}
            onChange={(e) => setSeal(e.target.value)}
          />
        </Field>
        <button type="submit" disabled={check.isPending}>
          {check.isPending ? 'Mencocokkan…' : 'Cocokkan'}
        </button>
      </form>
      {check.error && (
        <p className="outcome critical" role="alert">
          {check.error.message}
        </p>
      )}
      {check.data && (
        <p className={`outcome ${tone}`} role={tone === 'good' ? 'status' : 'alert'}>
          {check.data.message}
        </p>
      )}
    </section>
  );
}
