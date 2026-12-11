import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import { Loading, ProgressSummary, StatusBadge } from '../components/ui';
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
import { navigate } from '../router';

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
      <div className="card stack center">
        <span className="error big-icon">✕</span>
        <p>Session not found. {loadError}</p>
        <a className="btn" href="#/">
          Back to Home
        </a>
      </div>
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

  const cardFor = (item: ChecklistItemDefinition, index: number, canComplete: boolean) => (
    <ItemCard
      key={item.id}
      index={index}
      item={item}
      completion={completionFor(session, item.id)}
      linkedValue={linkedCalibrationValue(session, item)}
      threshold={session.cellDeviationThreshold}
      disabled={saving}
      onComplete={canComplete ? (value, notes) => handleComplete(item.id, value, notes) : undefined}
    />
  );

  return (
    <div className="stack session">
      <div className="card session-header">
        <div className="row nowrap-row">
          <a className="btn icon ghost" href="#/" aria-label="Back to Home">
            ←
          </a>
          <div className="grow">
            <h1>{session.checklistName}</h1>
            <div className="muted small">
              {session.mode === 'guided' ? 'Guided' : 'Regular'} · {session.diver || 'no diver'} · started{' '}
              {formatDateTime(session.startedAt)}
              {session.completedAt && ` · completed ${formatDateTime(session.completedAt)}`}
            </div>
          </div>
          <div className="session-status">
            <StatusBadge status={session.status} />
            <SaveState saving={saving} failed={saveFailed} demo={store.backend.kind === 'demo'} onRetry={retry} />
          </div>
        </div>
        <ProgressSummary completed={completed} total={total} />
      </div>

      {session.mode === 'guided' && !isReviewOnly ? (
        active ? (
          <>
            <p className="muted small">
              Step {session.checklist.items.indexOf(active) + 1} of {total}
            </p>
            {cardFor(active, session.checklist.items.indexOf(active), true)}
          </>
        ) : null
      ) : (
        <div className="stack-sm">
          {session.checklist.items.map((item, index) =>
            cardFor(item, index, !isReviewOnly && !completionFor(session, item.id)),
          )}
        </div>
      )}

      {session.status === 'completed' && (
        <div className="callout success">
          <strong>All checks completed, have a safe dive.</strong>
        </div>
      )}
      {session.status === 'abandoned' && <div className="callout">This session was abandoned.</div>}

      <div className="row">
        {session.status === 'ongoing' ? (
          <button className="btn outline danger wide" onClick={() => void handleAbandon()}>
            ✕ Mark Session Abandoned
          </button>
        ) : (
          <>
            <a className="btn" href="#/">
              ← Back to Home
            </a>
            <span className="spacer" />
            <button className="btn ghost danger small" onClick={() => void handleDelete()}>
              Delete session
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function SaveState(props: { saving: boolean; failed: boolean; demo: boolean; onRetry(): void }) {
  if (props.saving) return <span className="save saving">Saving…</span>;
  if (props.failed)
    return (
      <button className="save failed link-btn" onClick={props.onRetry}>
        ⚠ Not saved — retry
      </button>
    );
  return <span className="save saved">✓ Saved{props.demo ? '' : ' to Drive'}</span>;
}

// ---------------------------------------------------------------------------

function ItemCard(props: {
  index: number;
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
    <article className={`card item-card ${completed ? 'completed' : ''}`}>
      <div className="stack-sm">
        <div className="row nowrap-row top">
          <span className={`step ${completed ? 'done' : ''}`}>{completed ? '✓' : props.index + 1}</span>
          <div className="grow stack-xs">
            <h3>
              {item.title}
              {item.criticality === 'critical' && <span className="tag critical">critical</span>}
            </h3>
            {item.detail && <p className="muted">{item.detail}</p>}
            {item.expectedAction && <p className="expected">{item.expectedAction}</p>}
          </div>
        </div>

        {cal && (
          <CalibrationPanel
            cellCount={cal.cellCount}
            phase={cal.phase}
            value={calibration}
            readOnly={readOnly}
            onChange={setCalibration}
          />
        )}
        {lin && <LinearityPanel cellCount={lin.cellCount} value={linkedValue} threshold={props.threshold} />}
        {hasInput && (
          <div className="panel stack-xs">
            <label className="field">
              <span>
                {item.input!.label ?? 'Value'}
                {item.input!.unit && <span className="muted"> ({item.input!.unit})</span>}
              </span>
              {item.input!.type === 'choice' && item.input!.options?.length ? (
                <select value={inputValue} disabled={readOnly} onChange={(e) => setInputValue(e.target.value)}>
                  <option value="">—</option>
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
              <span key={w} className="warning-text small">
                ⚠ {w}
              </span>
            ))}
          </div>
        )}

        {item.notesEnabled &&
          (readOnly ? (
            completion?.notes && <p className="note">📝 {completion.notes}</p>
          ) : showNotes ? (
            <textarea
              rows={2}
              placeholder="Notes for this check…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          ) : (
            <button className="link-btn small" onClick={() => setShowNotes(true)}>
              + Add note
            </button>
          ))}

        {completion ? (
          <span className="muted small">🕒 Completed {formatDateTime(completion.completedAt, true)}</span>
        ) : onComplete ? (
          <>
            <button className="btn primary confirm" disabled={props.disabled || !linearityReady} onClick={confirm}>
              ✓ Confirm Check Complete
            </button>
            {!linearityReady && (
              <span className="muted small">Complete the air and oxygen millivolt steps before confirming linearity.</span>
            )}
          </>
        ) : (
          <span className="subtle small">Not completed in this session.</span>
        )}
      </div>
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
      <strong>
        {props.phase === 'air'
          ? 'Low cell millivolts in air'
          : props.phase === 'oxygen'
            ? 'High cell millivolts in oxygen'
            : 'Oxygen cell calibration'}
      </strong>
      <span className="muted small">Record the millivolt values for the later cell linearity confirmation.</span>
      {phases.map((phase) => (
        <div key={phase} className="stack-xs">
          <span className="small strong">{phase === 'air' ? 'Air calibration (21% O2)' : 'Oxygen calibration (100% O2)'}</span>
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
      <strong>Linearity worksheet</strong>
      {verdict === 'incomplete' ? (
        <span className="muted small">Complete the air and oxygen millivolt steps before confirming linearity.</span>
      ) : verdict === 'approved' ? (
        <strong className="success-text">Approved: cells are within threshold</strong>
      ) : (
        <strong className="warning-text">Warning: review cell deviation</strong>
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
