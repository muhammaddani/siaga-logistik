import type { AidRequest } from '@siaga/shared';
import { URGENCIES } from '@siaga/shared/allocation';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { formatDateTime, formatNumber, REQUEST_STATUS, URGENCY } from '../components/format.ts';
import {
  Badge,
  CommandForm,
  Empty,
  Field,
  integer,
  LinesEditor,
  LocationField,
  matches,
  Outcome,
  Page,
  Scroll,
  SearchBox,
  text,
  useCommand,
  useLines,
} from '../components/ui.tsx';
import { queries, useNames } from '../lib/store.ts';

export function RequestsPage() {
  const { data: requests = [] } = useQuery(queries.requests);
  const names = useNames();
  const [search, setSearch] = useState('');
  const shown = requests.filter((r) =>
    matches(
      search,
      `#${r.id}`,
      names.location(r.poskoId),
      URGENCY[r.urgency][0],
      REQUEST_STATUS[r.status][0],
      ...r.lines.map((l) => names.item(l.itemId)),
    ),
  );
  return (
    <Page title="Permintaan bantuan">
      <div className="columns">
        <NewRequest />
        <div className="stack">
          <SearchBox
            value={search}
            onChange={setSearch}
            placeholder="Cari posko, barang, urgensi, atau status"
          />
          {shown.length === 0 && (
            <Empty>{search ? 'Tidak ada yang cocok.' : 'Belum ada permintaan.'}</Empty>
          )}
          {shown.map((r) => (
            <RequestCard key={r.id} request={r} />
          ))}
        </div>
      </div>
    </Page>
  );
}

function NewRequest() {
  const lines = useLines();
  return (
    <section className="card">
      <h2>Ajukan permintaan</h2>
      <CommandForm
        submit="Kirim permintaan"
        success="Permintaan terkirim ke koordinator."
        onDone={lines.reset}
        build={(form) => ({
          path: '/requests',
          body: {
            poskoId: integer(form, 'poskoId'),
            urgency: text(form, 'urgency'),
            note: text(form, 'note'),
            lines: lines.value(),
          },
          offlineLabel: 'Permintaan bantuan',
        })}
      >
        <LocationField type="POSKO" name="poskoId" />
        <Field label="Urgensi">
          <select name="urgency" defaultValue="SEDANG">
            {URGENCIES.map((u) => (
              <option key={u} value={u}>
                {URGENCY[u][0]}
              </option>
            ))}
          </select>
        </Field>
        <LinesEditor lines={lines} />
        <Field label="Catatan">
          <textarea name="note" maxLength={500} rows={2} />
        </Field>
      </CommandForm>
    </section>
  );
}

function RequestCard({ request: r }: { request: AidRequest }) {
  const names = useNames();
  const cancel = useCommand();
  const canCancel = r.status === 'TERBUKA' && r.lines.every((l) => l.inProgress === 0);
  return (
    <article className="card">
      <header className="cardhead">
        <h2>
          #{r.id} {names.location(r.poskoId)}
        </h2>
        <Badge value={URGENCY[r.urgency]} />
        <Badge value={REQUEST_STATUS[r.status]} />
      </header>
      <p className="meta">
        {r.createdByName}, {formatDateTime(r.createdAt)}
        {r.note && ` · ${r.note}`}
      </p>
      <Scroll label="Rincian permintaan">
        <table>
          <thead>
            <tr>
              <th>Barang</th>
              <th className="num">Diminta</th>
              <th className="num">Diproses</th>
              <th className="num">Diterima</th>
            </tr>
          </thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.itemId}>
                <th scope="row">
                  {names.item(l.itemId)} <small>{names.unit(l.itemId)}</small>
                </th>
                <td className="num">{formatNumber(l.requested)}</td>
                <td className="num">{formatNumber(l.inProgress)}</td>
                <td className="num">{formatNumber(l.received)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Scroll>
      <Outcome command={cancel} />
      {canCancel && (
        <button
          type="button"
          className="quiet"
          disabled={cancel.isPending}
          onClick={() => {
            if (confirm(`Batalkan permintaan #${r.id}?`)) {
              cancel.mutate({ path: `/requests/${r.id}/cancel` });
            }
          }}
        >
          Batalkan permintaan
        </button>
      )}
    </article>
  );
}
