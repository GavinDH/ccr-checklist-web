import { FileWarning, FolderOpen, Plus, RefreshCw, Weight, Wrench } from 'lucide-react';
import { SetupStatusPill } from '../components/setup';
import { EmptyState, Group, Loading, PageHeader } from '../components/ui';
import { useApp } from '../AppContext';
import { useLoad } from '../hooks';
import { configTags, formatKg, type SetupSummary } from '../lib/setups';
import { href } from '../router';

/**
 * Weighting & trim setups. One page per unique gear configuration; setups the
 * diver is happy with are listed under "Balanced", everything else under
 * "Needs tuning".
 */
export function SetupsPage() {
  const { store } = useApp();
  const { data: setups, loading, reload } = useLoad(() => store.listSetups(), [store]);
  const folderUrl = store.backend.folderUrl('setups');

  const balanced = setups?.filter((s) => !s.error && s.status === 'balanced') ?? [];
  const tuning = setups?.filter((s) => s.error || s.status !== 'balanced') ?? [];

  return (
    <>
      <PageHeader
        title="Setups"
        subtitle="Lead and trim for every gear configuration."
        actions={
          <>
            {folderUrl && (
              <a
                className="icon-btn surface"
                href={folderUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Open setups folder in Drive"
                title="Setups folder"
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

      {loading || !setups ? (
        <Loading label="Loading setups…" />
      ) : setups.length === 0 ? (
        <EmptyState
          icon={<Weight size={28} />}
          title="No setups yet"
          body="Add your gear configuration and where your lead goes. Log each dive until it is balanced."
        />
      ) : (
        <>
          <Group title={`Needs tuning · ${tuning.length}`}>
            {tuning.length === 0 ? (
              <div className="row-block muted small">Nothing to tune. Every setup is balanced.</div>
            ) : (
              tuning.map((s) => <SetupCard key={s.id} setup={s} />)
            )}
          </Group>
          <Group title={`Balanced · ${balanced.length}`}>
            {balanced.length === 0 ? (
              <div className="row-block muted small">Setups you log as &ldquo;happy&rdquo; show up here.</div>
            ) : (
              balanced.map((s) => <SetupCard key={s.id} setup={s} />)
            )}
          </Group>
        </>
      )}

      <div className="footer-action">
        <a className="btn primary lg block" href={href({ name: 'setup-edit', id: null })}>
          <Plus size={20} /> New Setup
        </a>
      </div>
    </>
  );
}

function SetupCard({ setup }: { setup: SetupSummary }) {
  if (setup.error || !setup.config) {
    return (
      <a className="session-card" href={href({ name: 'setup', id: setup.id })}>
        <div className="session-card-top">
          <strong className="ellipsis">{setup.name}</strong>
          <FileWarning size={18} className="danger-text" />
        </div>
        <span className="danger-text small">{setup.error}</span>
      </a>
    );
  }
  const t = setup.totals;
  return (
    <a className="session-card" href={href({ name: 'setup', id: setup.id })}>
      <div className="session-card-top" style={{ alignItems: 'flex-start' }}>
        <div className="stack-xs grow">
          <strong>{setup.name}</strong>
          <span className="muted small">{configTags(setup.config).join(' · ')}</span>
        </div>
        <div className="setup-total">
          <strong>{formatKg(t.total)}</strong>
          <span className="tiny muted">
            L {t.left} · C {t.center} · R {t.right}
          </span>
        </div>
      </div>
      <div className="hstack">
        <SetupStatusPill status={setup.status} />
      </div>
      {setup.nextChange && (
        <span className="small warning-text inline-icon" style={{ alignItems: 'flex-start' }}>
          <Wrench size={14} style={{ marginTop: 3 }} /> {setup.nextChange}
        </span>
      )}
    </a>
  );
}
