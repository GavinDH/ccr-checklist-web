import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import {
  Ban,
  CircleAlert,
  CircleCheck,
  Clock,
  CloudOff,
  Check,
  Plus,
  StickyNote,
  Target,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { EmptyState, Loading, PageHeader, ProgressBar, StatusPill } from '../components/ui';
import {
  cellIds,
  createEmptyCellCalibrationPhase,
  createEmptyCellCalibrationValue,
  hasCompleteCalibrationPhase,
  linearityVerdict,
  parseCellCalibrationValue,
  type CellCalibrationValue,
} from '../lib/cellCalibration';
import { validateInput } from '../lib/checklists';
import { formatDateTime } from '../lib/sessionFile';
import {
  abandonSession,
  completeItem,
  completionFor,
  currentItem,
  linkedCalibrationValue,
  sessionProgress,
} from '../lib/sessions';
import type { CellCount, ChecklistItemCompletion, ChecklistItemDefinition, ChecklistSession } from '../lib/types';
import { href, navigate } from '../router';

/**
 * Session screen — mirrors the native app's session/[id] screen:
 * guided mode shows one enforced step at a time, regular mode the full list.
 * Every confirmation is saved to the session file in Drive immediately.
 */
export function SessionPage({ id }: { id: string }) {
  const { store, reportError } = useApp();
  const [session, setSession] = useState<ChecklistSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const pending = useRef<ChecklistSession | null>(null);

  useEffect(() => {
    let cancelled = false;
    store
      .loadSession(id)
      .then((s) => !cancelled && setSession(s))
      .catch((e) => {
        if (cancelled) return;
        setLoadError((e as Error).message);
        reportError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [id, store, reportError]);

  /** Shows the change immediately, then writes it to Drive. */
  const persist = useCallback(
    async (next: ChecklistSession) => {
      setSession(next);
      pending.current = next;
      setSaving(true);
      try {
        await store.saveSession(next);
        if (pending.current === next) {
          pending.current = null;
          setSaveFailed(false);
        }
      } catch (e) {
        setSaveFailed(true);
        reportError(e);
      } finally {
        setSaving(false);
      }
    },
    [store, reportError],
  );

  const retry = () => pending.current && void persist(pending.current);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pending.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  if (loadError) {
    return (
      <>
        <PageHeader back={href({ name: 'home' })} title="Session" />
        <EmptyState icon={<CircleAlert size={28} />} title="Session not found" body={loadError}>
          <a className="btn primary" href="#/">
            Back to History
          </a>
        </EmptyState>
      </>
    );
  }
  if (!session) return <Loading label="Loading session…" />;

  const { completed, total } = sessionProgress(session);
  const isReviewOnly = session.status !== 'ongoing';
  const active = currentItem(session);

  const handleComplete = (itemId: string, value: string | null, notes: string | null) => {
    void persist(completeItem(session, itemId, value, notes));
  };

  const handleAbandon = async () => {
    if (!confirm('Mark this session as abandoned?')) return;
    await persist(abandonSession(session));
    navigate({ name: 'home' });
  };

  const handleDelete = async () => {
    if (!confirm('Move this session file to the Google Drive trash?')) return;
    try {
      await store.deleteSession(session.id);
      navigate({ name: 'home' }, { replace: true });
    } catch (e) {
      reportError(e);
    }
  };

  const cardFor = (item: ChecklistItemDefinition, index: number, canComplete: boolean, focus = false) => (
    <ItemCard
      key={item.id}
      focus={focus}
      index={index}
      item={item}
      completion={completionFor(session, item.id)}
      linkedValue={linkedCalibrationValue(session, item)}
      threshold={session.cellDeviationThreshold}
      disabled={saving}
      onComplete={canComplete ? (value, notes) => handleComplete(item.id, value, notes) : undefined}
    />
  );

  const activeIndex = active ? session.checklist.items.indexOf(active) : -1;

  return (
    <div className="stack">
      <PageHeader
        back={href({ name: 'home' })}
        title={session.checklistName}
        subtitle={
          <>
            {session.mode === 'guided' ? 'Guided' : 'Regular'} · {session.diver || 'no diver'} · {formatDateTime(session.startedAt)}
          </>
        }
      />

      <section className="card session-hero" aria-label="Progress">
        <div className="stats">
          <div>
            <span className="big-number">{completed}</span>
            <span className="muted"> / {total} checks</span>
          </div>
          <StatusPill status={session.status} />
        </div>
        <ProgressBar completed={completed} total={total} done={session.status === 'completed'} />
        <div className="hstack spread small">
          <SaveState saving={saving} failed={saveFailed} demo={store.backend.kind === 'demo'} onRetry={retry} />
          {session.completedAt && (
            <span className="muted">Completed {formatDateTime(session.completedAt)}</span>
          )}
        </div>
      </section>

      {session.status === 'completed' && (
        <div className="card done-card">
          <span className="empty-icon">
            <CircleCheck size={30} />
          </span>
          <h2>All checks completed</h2>
          <p className="muted">Have a safe dive.</p>
        </div>
      )}
      {session.status === 'abandoned' && (
        <div className="card done-card abandoned">
          <span className="empty-icon">
            <Ban size={28} />
          </span>
          <h2>Session abandoned</h2>
          <p className="muted">The checks below show what was completed before it was stopped.</p>
        </div>
      )}

      {session.mode === 'guided' && !isReviewOnly ? (
        active && (
          <>
            <span className="step-label" style={{ padding: '4px 4px 0' }}>
              Step {activeIndex + 1} of {total}
            </span>
            {cardFor(active, activeIndex, true, true)}
          </>
        )
      ) : (
        <div className="stack-sm">
          {session.checklist.items.map((item, index) =>
            cardFor(item, index, !isReviewOnly && !completionFor(session, item.id)),
          )}
        </div>
      )}

      <div className="stack-sm" style={{ marginTop: 8 }}>
        {session.status === 'ongoing' ? (
          <button className="btn ghost danger block" onClick={() => void handleAbandon()}>
            <Ban size={18} /> Mark Session Abandoned
          </button>
        ) : (
          <>
            <a className="btn surface block" href="#/">
              Back to History
            </a>
            <button className="btn ghost danger block" onClick={() => void handleDelete()}>
              <Trash2 size={18} /> Delete session
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function SaveState(props: { saving: boolean; failed: boolean; demo: boolean; onRetry(): void }) {
  if (props.saving)
    return (
      <span className="save-state">
        <span className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> Saving…
      </span>
    );
  if (props.failed)
    return (
      <button className="save-state failed" onClick={props.onRetry}>
        <CloudOff size={14} /> Not saved, tap to retry
      </button>
    );
  return (
    <span className="save-state saved">
      <Check size={14} strokeWidth={3} /> Saved{props.demo ? ' in this browser' : ' to Drive'}
    </span>
  );
}

// ---------------------------------------------------------------------------

function ItemCard(props: {
  index: number;
  focus?: boolean;
  item: ChecklistItemDefinition;
  completion?: ChecklistItemCompletion;
  linkedValue: CellCalibrationValue | null;
  threshold: number;
  disabled: boolean;
  onComplete?: (value: string | null, notes: string | null) => void;
}) {
  const { item, completion, linkedValue, onComplete } = props;
  const completed = Boolean(completion);
  const readOnly = completed || !onComplete;
  const cal = item.cellCalibration?.enabled ? item.cellCalibration : undefined;
  const lin = item.linearityCheck?.enabled ? item.linearityCheck : undefined;
  const hasInput = !cal && !lin && item.input && item.input.type !== 'none';

  const [calibration, setCalibration] = useState<CellCalibrationValue>(
    () => parseCellCalibrationValue(completion?.value ?? null) ?? (cal ? createEmptyCellCalibrationValue(cal.cellCount) : {}),
  );
  const [inputValue, setInputValue] = useState(hasInput ? (completion?.value ?? '') : '');
  const [notes, setNotes] = useState(completion?.notes ?? '');
  const [showNotes, setShowNotes] = useState(Boolean(completion?.notes));

  const linearityReady = lin
    ? hasCompleteCalibrationPhase(linkedValue ?? {}, 'air', lin.cellCount) &&
      hasCompleteCalibrationPhase(linkedValue ?? {}, 'oxygen', lin.cellCount)
    : true;
  const inputWarnings = hasInput && !readOnly ? validateInput(item.input, inputValue) : [];

  const confirm = () => {
    let value: string | null = null;
    if (cal) {
      // Like the native app: a single-phase step stores only its own phase.
      const stored: CellCalibrationValue =
        cal.phase === 'both'
          ? calibration
          : ({ [cal.phase]: calibration[cal.phase] ?? createEmptyCellCalibrationPhase(cal.cellCount) } as CellCalibrationValue);
      value = JSON.stringify(stored);
    } else if (hasInput) {
      value = inputValue.trim() || null;
    }
    onComplete?.(value, item.notesEnabled ? notes : null);
  };

  return (
    <article className={`card item-card ${completed ? 'completed' : ''} ${props.focus ? 'focus' : ''}`}>
      <div className="item-head">
        <span className={`step ${completed ? 'done' : onComplete ? 'current' : ''}`}>
          {completed ? <Check size={17} strokeWidth={3} /> : props.index + 1}
        </span>
        <div className="item-head-text">
          {item.criticality === 'critical' && (
            <span className="tag critical">
              <TriangleAlert size={12} /> Critical
            </span>
          )}
          <h3>{item.title}</h3>
          {item.detail && <p className="muted">{item.detail}</p>}
        </div>
      </div>
      {item.expectedAction && (
        <p className="expected">
          <Target size={16} /> {item.expectedAction}
        </p>
      )}

      {cal && (
        <CalibrationPanel cellCount={cal.cellCount} phase={cal.phase} value={calibration} readOnly={readOnly} onChange={setCalibration} />
      )}
      {lin && <LinearityPanel cellCount={lin.cellCount} value={linkedValue} threshold={props.threshold} />}
      {hasInput && (
        <div className="stack-xs">
          <label className="field">
            <span>
              {item.input!.label ?? 'Value'}
              {item.input!.unit && <span className="muted"> ({item.input!.unit})</span>}
            </span>
            {item.input!.type === 'choice' && item.input!.options?.length ? (
              <select value={inputValue} disabled={readOnly} onChange={(e) => setInputValue(e.target.value)}>
                <option value="">Select…</option>
                {item.input!.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <input
                value={inputValue}
                readOnly={readOnly}
                inputMode={item.input!.type === 'number' ? 'decimal' : undefined}
                placeholder={item.input!.placeholder}
                onChange={(e) => setInputValue(e.target.value)}
              />
            )}
          </label>
          {inputWarnings.map((w) => (
            <span key={w} className="warning-text small inline-icon">
              <TriangleAlert size={14} /> {w}
            </span>
          ))}
        </div>
      )}

      {item.notesEnabled &&
        (readOnly ? (
          completion?.notes && (
            <p className="note">
              <StickyNote size={16} /> {completion.notes}
            </p>
          )
        ) : showNotes ? (
          <textarea rows={2} placeholder="Notes for this check…" value={notes} onChange={(e) => setNotes(e.target.value)} />
        ) : (
          <button className="link-btn small" onClick={() => setShowNotes(true)}>
            <Plus size={16} /> Add note
          </button>
        ))}

      {completion ? (
        <span className="completed-at">
          <Clock size={14} /> Completed {formatDateTime(completion.completedAt, true)}
        </span>
      ) : onComplete ? (
        <>
          <button
            className={`btn primary block ${props.focus ? 'lg' : ''}`}
            disabled={props.disabled || !linearityReady}
            onClick={confirm}
          >
            <Check size={20} strokeWidth={2.6} /> Confirm Check Complete
          </button>
          {!linearityReady && (
            <span className="muted small">Complete the air and oxygen millivolt steps before confirming linearity.</span>
          )}
        </>
      ) : (
        <span className="subtle small">Not completed in this session.</span>
      )}
    </article>
  );
}

function CalibrationPanel(props: {
  cellCount: CellCount;
  phase: 'air' | 'oxygen' | 'both';
  value: CellCalibrationValue;
  readOnly: boolean;
  onChange(value: CellCalibrationValue): void;
}) {
  const phases = props.phase === 'both' ? (['air', 'oxygen'] as const) : ([props.phase] as const);
  const set = (phase: 'air' | 'oxygen', cellId: string, text: string) =>
    props.onChange({ ...props.value, [phase]: { ...props.value[phase], [cellId]: text } });

  return (
    <div className="panel stack-sm">
      <strong className="small">
        {props.phase === 'air'
          ? 'Low cell millivolts in air'
          : props.phase === 'oxygen'
            ? 'High cell millivolts in oxygen'
            : 'Oxygen cell calibration'}
      </strong>
      <span className="muted small">Record the millivolt values for the later cell linearity confirmation.</span>
      {phases.map((phase) => (
        <div key={phase} className="stack-xs">
          <span className="tiny strong muted">{phase === 'air' ? 'Air calibration (21% O2)' : 'Oxygen calibration (100% O2)'}</span>
          <div className="cells">
            {cellIds(props.cellCount).map((cellId) => (
              <label key={cellId} className="field">
                <span className="muted small">{cellId.toUpperCase()}</span>
                <input
                  inputMode="decimal"
                  placeholder="mV"
                  aria-label={`${phase} ${cellId} millivolts`}
                  value={props.value[phase]?.[cellId] ?? ''}
                  readOnly={props.readOnly}
                  onChange={(e) => set(phase, cellId, e.target.value)}
                />
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function LinearityPanel(props: { cellCount: CellCount; value: CellCalibrationValue | null; threshold: number }) {
  const { verdict, results } = linearityVerdict(props.value, props.cellCount, props.threshold);
  const fmt = (n: number | null) => (n === null ? '–' : n.toFixed(2));

  return (
    <div className="panel stack-sm">
      <strong className="small">Linearity worksheet</strong>
      {verdict === 'incomplete' ? (
        <span className="muted small">Complete the air and oxygen millivolt steps before confirming linearity.</span>
      ) : verdict === 'approved' ? (
        <span className="verdict approved">
          <CircleCheck size={18} /> Approved: cells are within threshold
        </span>
      ) : (
        <span className="verdict warning">
          <TriangleAlert size={18} /> Warning: review cell deviation
        </span>
      )}
      <span className="muted small">
        Compared against air_voltage / 0.21. Warning threshold: +/-{props.threshold}%. Warnings do not block checklist
        progression.
      </span>
      <div className="table-wrap">
        <table className="worksheet">
          <thead>
            <tr>
              <th>Cell</th>
              <th>MV</th>
              <th>/.21</th>
              <th>Actual</th>
              <th>%</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => (
              <tr key={r.cellId}>
                <td>{r.cellId.toUpperCase()}</td>
                <td>{fmt(r.airVoltage)}</td>
                <td>{fmt(r.theoreticalValue)}</td>
                <td>{fmt(r.oxygenVoltage)}</td>
                <td className={`pct ${r.state}`}>{r.percentage === null ? '–' : `${r.percentage.toFixed(1)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
