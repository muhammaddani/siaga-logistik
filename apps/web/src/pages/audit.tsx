import type { AuditVerification } from '@siaga/shared';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { formatDateTime, formatNumber } from '../components/format.ts';
import { LoadMore, Page, Scroll } from '../components/ui.tsx';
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
      <section className="card">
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
            Utuh: {formatNumber(result.checked)} catatan diperiksa. Simpan hash terakhir ini di luar
            sistem sebagai pembanding: <code>{result.headHash ?? 'belum ada catatan'}</code>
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
