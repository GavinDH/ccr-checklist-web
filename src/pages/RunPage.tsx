import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import { Loading, ProgressBar, RunStatusBadge } from '../components/ui';
import { formatDateTime, progressText, runProgress, statusDef } from '../lib/runFormat';
import { PENDING, type ChecklistRun, type TemplateItem } from '../lib/types';
import { navigate } from '../router';

type SaveState = 'saved' | 'pending' | 'saving' | 'error';

const SAVE_DELAY_MS = 800;
const RETRY_DELAY_MS = 10_000;

export function RunPage({ id }: { id: string }) {
  const { store, settings, userName, reportError } = useApp();
  const [run, setRun] = useState<ChecklistRun | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [onlyOpen, setOnlyOpen] = useState(false);

  // --- autosave -------------------------------------------------------------
  const latest = useRef<ChecklistRun | null>(null);
  const savedVersion = useRef<ChecklistRun | null>(null);
  const saving = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (saving.current || !latest.current || latest.current === savedVersion.current) return;
    saving.current = true;
    const snapshot = latest.current;
    setSaveState('saving');
    try {
      await store.saveRun(snapshot, settings);
      savedVersion.current = snapshot;
      saving.current = false;
      if (latest.current !== snapshot) {
        void flush(); // more changes came in while saving
      } else {
        setSaveState('saved');
      }
    } catch (e) {
      saving.current = false;
      setSaveState('error');
      reportError(e);
      timer.current = window.setTimeout(() => void flush(), RETRY_DELAY_MS);
    }
  }, [store, settings, reportError]);

  const update = useCallback(
    (change: (r: ChecklistRun) => ChecklistRun, immediate = false) => {
      if (!latest.current) return;
      const next = { ...change(latest.current), updatedAt: new Date().toISOString() };
      latest.current = next;
      setRun(next);
      setSaveState('pending');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), immediate ? 0 : SAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    let cancelled = false;
    store
      .loadRun(id)
      .then((r) => {
        if (cancelled) return;
        latest.current = savedVersion.current = r;
        setRun(r);
      })
      .catch((e) => {
        if (cancelled) return;
        setLoadError((e as Error).message);
        reportError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [id, store, reportError]);

  // Save when leaving the page; warn when closing the tab with unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (latest.current !== savedVersion.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      void flush();
    };
  }, [flush]);

  if (loadError) {
    return (
      <div className="card">
        <h2>Could not open this checklist</h2>
        <p>{loadError}</p>
        <a href="#/">← Back</a>
      </div>
    );
  }
  if (!run) return <Loading label="Loading checklist…" />;

  const progress = runProgress(run, settings);
  const editable = run.status === 'in_progress';
  const who = run.operator || userName;

  const setItem = (item: TemplateItem, patch: Partial<ChecklistRun['items'][string]>) =>
    update((r) => {
      const prev = r.items[item.id] ?? { status: PENDING, comment: '', updatedAt: null, updatedBy: '' };
      return {
        ...r,
        items: {
          ...r.items,
          [item.id]: { ...prev, ...patch, updatedAt: new Date().toISOString(), updatedBy: who },
        },
      };
    }, 'status' in patch);

  const finish = () => {
    if (progress.requiredPending > 0) {
      alert(`${progress.requiredPending} required item(s) still need an answer before this checklist can be finished.`);
      return;
    }
    if (
      progress.pending > 0 &&
      settings.confirmFinishWithPending &&
      !confirm(`${progress.pending} item(s) are still pending. Finish anyway?`)
    )
      return;
    update((r) => ({ ...r, status: 'completed', finishedAt: new Date().toISOString() }), true);
  };

  const abort = () => {
    if (!confirm('Abort this checklist? It is kept in the history marked as ABORTED.')) return;
    update((r) => ({ ...r, status: 'aborted', finishedAt: new Date().toISOString() }), true);
  };

  const reopen = () => update((r) => ({ ...r, status: 'in_progress', finishedAt: null }), true);

  const remove = async () => {
    if (!confirm('Move this checklist file to the Google Drive trash?')) return;
    try {
      window.clearTimeout(timer.current);
      latest.current = savedVersion.current; // nothing left to save
      await store.deleteRun(run.id);
      navigate({ name: 'home' });
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="stack run">
      <div className="card run-header">
        <div className="run-title">
          <div>
            <h1>{run.title}</h1>
            <div className="muted small">
              {run.templateName} · {run.operator || 'no operator'} · started {formatDateTime(run.startedAt)}
              {run.finishedAt && ` · finished ${formatDateTime(run.finishedAt)}`}
            </div>
          </div>
          <div className="run-status">
            <RunStatusBadge status={run.status} />
            <SaveIndicator
              state={saveState}
              target={store.backend.kind === 'drive' ? 'Drive' : 'browser'}
              onRetry={() => void flush()}
            />
          </div>
        </div>
        <ProgressBar progress={progress} settings={settings} />
        <div className="row spread">
          <span className="muted small">
            {progressText(progress)}
            {progress.requiredPending > 0 && ` · ${progress.requiredPending} required open`}
          </span>
          <label className="small check">
            <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Only show
            open items
          </label>
        </div>
      </div>

      {run.template.description && <p className="muted">{run.template.description}</p>}

      {run.template.sections.map((section) => {
        const items = section.items.filter((it) => !onlyOpen || (run.items[it.id]?.status ?? PENDING) === PENDING);
        if (items.length === 0) return null;
        return (
          <section key={section.id} className="card section">
            {section.title && <h2>{section.title}</h2>}
            <ul className="items">
              {items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  run={run}
                  editable={editable}
                  onStatus={(status) => setItem(item, { status })}
                  onComment={(comment) => setItem(item, { comment })}
                />
              ))}
            </ul>
          </section>
        );
      })}

      <section className="card">
        <h2>Notes</h2>
        <textarea
          className="notes"
          value={run.notes}
          disabled={!editable}
          placeholder={editable ? 'General remarks about this run…' : 'No notes'}
          onChange={(e) => update((r) => ({ ...r, notes: e.target.value }))}
          rows={4}
        />
      </section>

      <div className="row actions">
        {editable ? (
          <>
            <button className="btn primary" onClick={finish}>
              ✔ Finish checklist
            </button>
            <button className="btn ghost" onClick={abort}>
              Abort
            </button>
          </>
        ) : (
          <button className="btn" onClick={reopen}>
            Reopen for editing
          </button>
        )}
        <span className="spacer" />
        <button className="btn ghost danger" onClick={() => void remove()}>
          Delete
        </button>
      </div>
    </div>
  );
}

function ItemRow(props: {
  item: TemplateItem;
  run: ChecklistRun;
  editable: boolean;
  onStatus(status: string): void;
  onComment(comment: string): void;
}) {
  const { settings } = useApp();
  const { item, run, editable } = props;
  const state = run.items[item.id] ?? { status: PENDING, comment: '', updatedAt: null, updatedBy: '' };
  const [showComment, setShowComment] = useState(Boolean(state.comment));
  const current = statusDef(settings, state.status);

  return (
    <li className={`item ${state.status === PENDING ? 'open' : 'answered'}`} style={{ borderLeftColor: current.color }}>
      <div className="item-main">
        <div className="item-text">
          <span className="item-icon" aria-hidden>
            {current.icon}
          </span>
          <div>
            <div>
              {item.text}
              {item.required && <span className="tag">required</span>}
            </div>
            {item.details && <div className="muted small details">{item.details}</div>}
            {state.updatedAt && state.status !== PENDING && (
              <div className="muted tiny">
                {current.label} · {formatDateTime(state.updatedAt)}
                {state.updatedBy && ` · ${state.updatedBy}`}
              </div>
            )}
          </div>
        </div>
        <div className="item-actions">
          {settings.itemStatuses.map((s) => {
            const active = state.status === s.id;
            return (
              <button
                key={s.id}
                className={`status-btn ${active ? 'active' : ''}`}
                style={active ? { background: s.color, borderColor: s.color } : { color: s.color }}
                disabled={!editable}
                aria-pressed={active}
                title={active ? `Clear "${s.label}"` : s.label}
                onClick={() => props.onStatus(active ? PENDING : s.id)}
              >
                <span aria-hidden>{s.icon}</span> {s.label}
              </button>
            );
          })}
          <button
            className={`status-btn comment ${state.comment ? 'has' : ''}`}
            onClick={() => setShowComment((v) => !v)}
            title="Comment"
            aria-expanded={showComment}
          >
            💬
          </button>
        </div>
      </div>
      {showComment && (
        <textarea
          className="comment"
          value={state.comment}
          disabled={!editable}
          placeholder="Comment…"
          rows={2}
          onChange={(e) => props.onComment(e.target.value)}
        />
      )}
    </li>
  );
}

function SaveIndicator({ state, target, onRetry }: { state: SaveState; target: string; onRetry(): void }) {
  switch (state) {
    case 'saved':
      return <span className="save saved">✓ Saved to {target}</span>;
    case 'pending':
    case 'saving':
      return <span className="save saving">Saving…</span>;
    case 'error':
      return (
        <button className="save error link-btn" onClick={onRetry}>
          ⚠ Not saved — retry
        </button>
      );
  }
}
