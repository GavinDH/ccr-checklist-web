import { useMemo, useState } from 'react';
import { useApp } from '../AppContext';
import { Empty, Loading, RunStatusBadge } from '../components/ui';
import { useLoad } from '../hooks';
import { formatDateTime } from '../lib/runFormat';
import type { RunStatus } from '../lib/types';
import { href } from '../router';

export function HistoryPage() {
  const { store } = useApp();
  const { data: runs, loading, reload } = useLoad(() => store.listRuns(), [store]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<RunStatus | 'all'>('all');
  const runsUrl = store.backend.folderUrl('runs');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (runs ?? []).filter(
      (r) =>
        (status === 'all' || r.status === status) &&
        (!q || [r.title, r.templateName, r.operator, r.fileName].some((v) => v.toLowerCase().includes(q))),
    );
  }, [runs, query, status]);

  return (
    <div className="stack">
      <div className="section-head">
        <h1>History</h1>
        <div className="row">
          {runsUrl && (
            <a className="btn small ghost" href={runsUrl} target="_blank" rel="noreferrer">
              📁 Open Runs folder
            </a>
          )}
          <button className="btn small ghost" onClick={() => void reload()}>
            ↻ Refresh
          </button>
        </div>
      </div>
      <div className="row filters">
        <input
          type="search"
          placeholder="Search name, checklist or operator…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select value={status} onChange={(e) => setStatus(e.target.value as RunStatus | 'all')}>
          <option value="all">All statuses</option>
          <option value="in_progress">In progress</option>
          <option value="completed">Completed</option>
          <option value="aborted">Aborted</option>
        </select>
      </div>
      {loading || !runs ? (
        <Loading />
      ) : filtered.length === 0 ? (
        <Empty>{runs.length ? 'No checklists match your filter.' : 'No checklists have been run yet.'}</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Started</th>
                <th>Name</th>
                <th>Operator</th>
                <th>Result</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} onClick={() => (window.location.hash = href({ name: 'run', id: r.id }))}>
                  <td className="nowrap">{formatDateTime(r.startedAt)}</td>
                  <td>
                    <a href={href({ name: 'run', id: r.id })}>{r.title}</a>
                    {r.templateName && <div className="muted tiny">{r.templateName}</div>}
                  </td>
                  <td>{r.operator}</td>
                  <td className="small">{r.progress}</td>
                  <td>
                    <RunStatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
