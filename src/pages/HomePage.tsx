import { Calendar, ChevronRight, ClipboardList, FolderOpen, Play, RefreshCw, User } from 'lucide-react';
import { useApp } from '../AppContext';
import { EmptyState, Group, Loading, PageHeader, StatusPill } from '../components/ui';
import { useLoad } from '../hooks';
import { formatDateTime } from '../lib/sessionFile';
import type { SessionSummary } from '../lib/types';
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
    <>
      <PageHeader
        title="History"
        subtitle="Your timestamped pre-dive checks."
        actions={
          <>
            {sessionsUrl && (
              <a
                className="icon-btn surface"
                href={sessionsUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Open sessions folder in Drive"
                title="Sessions folder"
              >
                <FolderOpen size={18} />
              </a>
            )}
            <button className="icon-btn surface" onClick={() => void reload()} aria-label="Refresh" title="Refresh">
              <RefreshCw size={18} />
            </button>
          </>
        }
      />

      {loading || !sessions ? (
        <Loading label="Loading checklist history…" />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon={<ClipboardList size={28} />}
          title="No sessions yet"
          body="Start your first pre-dive checklist. Completed and ongoing sessions will appear here."
        />
      ) : (
        <>
          {ongoing.length > 0 && (
            <Group title="In progress">
              {ongoing.map((s) => (
                <SessionRow key={s.id} session={s} resume />
              ))}
            </Group>
          )}
          {history.length > 0 && (
            <Group title="Previous checklists">
              {history.map((s) => (
                <SessionRow key={s.id} session={s} />
              ))}
            </Group>
          )}
        </>
      )}

      <div className="footer-action">
        <button className="btn primary lg block" onClick={handleStart}>
          <Play size={20} fill="currentColor" /> Start New Checklist
        </button>
      </div>
    </>
  );
}

function SessionRow({ session, resume }: { session: SessionSummary; resume?: boolean }) {
  return (
    <a className="session-card" href={href({ name: 'session', id: session.id })}>
      <div className="session-card-top">
        <strong className="ellipsis">{session.checklistName}</strong>
        <StatusPill status={session.status} />
      </div>
      <div className="session-meta">
        <span>
          <Calendar size={14} /> {formatDateTime(resume ? session.startedAt : session.completedAt || session.startedAt)}
        </span>
        {session.progress && <span>{session.progress}</span>}
        {session.diver && (
          <span>
            <User size={14} /> {session.diver}
          </span>
        )}
      </div>
      {resume && (
        <span className="link-btn small">
          Resume checklist <ChevronRight size={16} />
        </span>
      )}
    </a>
  );
}
