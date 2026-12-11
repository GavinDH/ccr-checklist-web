import { useApp } from '../AppContext';
import { EmptyState, Loading, StatusBadge } from '../components/ui';
import { useLoad } from '../hooks';
import { formatDateTime } from '../lib/sessionFile';
import { href, navigate } from '../router';

/** Mirrors the native Home tab: checklist history + "Start New CCR Checklist". */
export function HomePage() {
  const { store, settings } = useApp();
  const { data: sessions, loading, reload } = useLoad(() => store.listSessions(), [store]);
  const sessionsUrl = store.backend.folderUrl('sessions');

  const handleStart = () => {
    if (settings.enabledChecklists.length === 0) {
      navigate({ name: 'checklists', message: 'Please select your CCR checklist/rebreather first.' });
      return;
    }
    navigate({ name: 'start' });
  };

  const ongoing = sessions?.filter((s) => s.status === 'ongoing') ?? [];
  const history = sessions?.filter((s) => s.status !== 'ongoing') ?? [];

  return (
    <div className="stack page-with-footer">
      <div className="page-head">
        <span className="page-icon" aria-hidden>
          📋
        </span>
        <div>
          <h1>CCR Checklist History</h1>
          <p className="muted">Safety-focused pre-dive checklist control.</p>
        </div>
        <div className="row">
          {sessionsUrl && (
            <a className="btn small ghost" href={sessionsUrl} target="_blank" rel="noreferrer">
              📁 Sessions folder
            </a>
          )}
          <button className="btn small ghost" onClick={() => void reload()} title="Refresh">
            ↻ Refresh
          </button>
        </div>
      </div>

      {loading || !sessions ? (
        <Loading label="Loading checklist history…" />
      ) : sessions.length === 0 ? (
        <EmptyState title="No sessions recorded" body="Completed and ongoing checklist sessions will appear here." />
      ) : (
        <>
          {ongoing.length > 0 && (
            <section className="stack-sm">
              <h2>Ongoing</h2>
              {ongoing.map((s) => (
                <SessionRow key={s.id} {...s} />
              ))}
            </section>
          )}
          {history.length > 0 && (
            <section className="stack-sm">
              {ongoing.length > 0 && <h2>History</h2>}
              {history.map((s) => (
                <SessionRow key={s.id} {...s} />
              ))}
            </section>
          )}
        </>
      )}

      <div className="footer-action">
        <button className="btn primary xl" onClick={handleStart}>
          ▶ Start New CCR Checklist
        </button>
      </div>
    </div>
  );
}

function SessionRow(props: {
  id: string;
  checklistName: string;
  status: 'ongoing' | 'completed' | 'abandoned';
  startedAt: string;
  completedAt: string | null;
  progress: string;
  diver: string;
}) {
  return (
    <a className="card session-row" href={href({ name: 'session', id: props.id })}>
      <div>
        <strong className="lg">{props.checklistName}</strong>
        <div className="muted">
          {formatDateTime(props.completedAt || props.startedAt)}
          {props.progress && ` · ${props.progress}`}
          {props.diver && ` · ${props.diver}`}
        </div>
      </div>
      <StatusBadge status={props.status} />
    </a>
  );
}
