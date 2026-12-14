import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import {
  Ban,
  Camera,
  CircleAlert,
  CircleCheck,
  Clock,
  CloudOff,
  Check,
  Plus,
  ScanLine,
  Share,
  StickyNote,
  Target,
  Timer,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { CameraSheet } from '../components/camera';
import { ShareSheet } from '../components/share';
import { PhotoThumb, primePhotoUrl } from '../components/photos';
import { compressImage } from '../lib/image';
import { readPhotoMillivolts } from '../lib/scan';
import { MILLIVOLT_RANGE, millivoltsOutOfRange } from '../lib/ocr';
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
  addPhoto,
  completeItem,
  completionFor,
  currentItem,
  formatDuration,
  linkedCalibrationValue,
  photoPairSeconds,
  photosFor,
  removePhoto,
  sessionProgress,
} from '../lib/sessions';
import type {
  CellCount,
  ChecklistItemCompletion,
  ChecklistItemDefinition,
  ChecklistSession,
  PhotoPairConfig,
  PhotoRef,
} from '../lib/types';

type AddPhoto = (image: Blob, role: PhotoRef['role'], extra?: Pick<PhotoRef, 'phase' | 'readValues'>) => Promise<PhotoRef>;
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
  const [sharing, setSharing] = useState(false);
  const pending = useRef<ChecklistSession | null>(null);
  /** Latest session, so photo uploads that finish later never overwrite newer changes. */
  const latest = useRef<ChecklistSession | null>(null);

  useEffect(() => {
    let cancelled = false;
    store
      .loadSession(id)
      .then((s) => {
        if (cancelled) return;
        latest.current = s;
        setSession(s);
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

  /** Shows the change immediately, then writes it to Drive. */
  const persist = useCallback(
    async (next: ChecklistSession) => {
      setSession(next);
      latest.current = next;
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
    void persist(completeItem(latest.current ?? session, itemId, value, notes));
  };

  /** Uploads a photo to the Photos folder and links it to the item in the session file. */
  const handleAddPhoto = async (
    item: ChecklistItemDefinition,
    image: Blob,
    role: PhotoRef['role'],
    extra?: Pick<PhotoRef, 'phase' | 'readValues'>,
  ): Promise<PhotoRef> => {
    const ref = await store.savePhoto(latest.current ?? session, item, image, role, extra);
    primePhotoUrl(ref.fileId, image);
    await persist(addPhoto(latest.current ?? session, item.id, ref));
    return ref;
  };

  const handleRemovePhoto = async (item: ChecklistItemDefinition, fileId: string) => {
    if (!confirm('Remove this photo? It is moved to the Drive trash.')) return;
    await persist(removePhoto(latest.current ?? session, item.id, fileId));
    store.deletePhoto(fileId).catch(reportError);
  };

  const handleAbandon = async () => {
    if (!confirm('Mark this session as abandoned?')) return;
    await persist(abandonSession(latest.current ?? session));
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
      photos={photosFor(session, item.id)}
      onAddPhoto={canComplete ? (image, role, extra) => handleAddPhoto(item, image, role, extra) : undefined}
      onRemovePhoto={canComplete ? (fileId) => void handleRemovePhoto(item, fileId) : undefined}
      onError={reportError}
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
        actions={
          <button type="button" className="icon-btn surface" aria-label="Share checklist as image or PDF" onClick={() => setSharing(true)}>
            <Share size={18} />
          </button>
        }
      />
      {sharing && <ShareSheet session={session} onClose={() => setSharing(false)} />}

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
            <button className="btn primary block" onClick={() => setSharing(true)}>
              <Share size={18} /> Share as image or PDF
            </button>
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
  photos: PhotoRef[];
  onAddPhoto?: AddPhoto;
  onRemovePhoto?: (fileId: string) => void;
  onError(e: unknown): void;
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
  const [ocr, setOcr] = useState<Partial<Record<'air' | 'oxygen', OcrState>>>({});
  const [camera, setCamera] = useState<{ mode: 'read'; phase: 'air' | 'oxygen' } | { mode: 'photo'; role: 'before' | 'after' } | null>(
    null,
  );
  const [pairBusy, setPairBusy] = useState<'before' | 'after' | null>(null);
  const pair = item.photoPair?.enabled ? item.photoPair : undefined;

  const fillValues = (phase: 'air' | 'oxygen', values: string[]) => {
    if (!cal) return;
    setCalibration((c) => ({
      ...c,
      [phase]: Object.fromEntries(cellIds(cal.cellCount).map((id, i) => [id, values[i]])),
    }));
  };

  /** Values read live by the camera: fill them in and keep the frame as a photo. */
  const applyCameraReading = async (phase: 'air' | 'oxygen', photo: Blob, values: string[] | null) => {
    setCamera(null);
    if (!props.onAddPhoto) return;
    if (values) {
      fillValues(phase, values);
      setOcr((o) => ({ ...o, [phase]: { status: 'filled', source: 'camera', values } }));
    } else {
      setOcr((o) => ({ ...o, [phase]: undefined }));
    }
    try {
      await props.onAddPhoto(photo, 'screen', { phase, readValues: values ?? undefined });
    } catch (e) {
      props.onError(e);
    }
  };

  /** Saves a chosen photo and fills in the millivolts it can read from it. */
  const readPhoto = async (phase: 'air' | 'oxygen', file: File) => {
    setCamera(null);
    if (!cal || !props.onAddPhoto) return;
    setOcr((o) => ({ ...o, [phase]: { status: 'reading' } }));
    try {
      const [image, reading] = await Promise.all([
        compressImage(file),
        readPhotoMillivolts(file, cal.cellCount, phase).catch(() => null),
      ]);
      if (reading?.values) fillValues(phase, reading.values);
      setOcr((o) => ({ ...o, [phase]: { status: reading?.values ? 'filled' : 'failed', source: 'photo', numbers: reading?.numbers ?? [], values: reading?.values ?? null } }));
      await props.onAddPhoto(image, 'screen', { phase, readValues: reading?.numbers.slice(0, 12) });
    } catch (e) {
      setOcr((o) => ({ ...o, [phase]: { status: 'error' } }));
      props.onError(e);
    }
  };

  const takePairPhoto = async (role: 'before' | 'after', image: Blob) => {
    setCamera(null);
    if (!props.onAddPhoto) return;
    setPairBusy(role);
    try {
      await props.onAddPhoto(image instanceof File ? await compressImage(image) : image, role);
    } catch (e) {
      props.onError(e);
    } finally {
      setPairBusy(null);
    }
  };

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
        <CalibrationPanel
          cellCount={cal.cellCount}
          phase={cal.phase}
          value={calibration}
          readOnly={readOnly}
          onChange={setCalibration}
          photos={props.photos}
          ocr={ocr}
          onScan={!readOnly && props.onAddPhoto ? (phase) => setCamera({ mode: 'read', phase }) : undefined}
          onRemovePhoto={!readOnly ? props.onRemovePhoto : undefined}
        />
      )}
      {pair && (
        <PhotoPairPanel
          config={pair}
          photos={props.photos.filter((p) => p.role !== 'screen')}
          busy={pairBusy}
          onTake={!readOnly && props.onAddPhoto ? (role) => setCamera({ mode: 'photo', role }) : undefined}
          onRemove={!readOnly ? props.onRemovePhoto : undefined}
        />
      )}
      {!cal && !pair && props.photos.length > 0 && (
        <div className="photo-strip">
          {props.photos.map((p) => (
            <PhotoThumb key={p.fileId} photo={p} onRemove={props.onRemovePhoto && !readOnly ? () => props.onRemovePhoto!(p.fileId) : undefined} />
          ))}
        </div>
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
      {camera?.mode === 'read' && cal && (
        <CameraSheet
          mode="read"
          title={camera.phase === 'air' ? 'Air millivolts' : 'Oxygen millivolts'}
          cellCount={cal.cellCount}
          phase={camera.phase}
          onClose={() => setCamera(null)}
          onCapture={(photo, values) => void applyCameraReading(camera.phase, photo, values)}
          onFile={(file) => void readPhoto(camera.phase, file)}
        />
      )}
      {camera?.mode === 'photo' && (
        <CameraSheet
          mode="photo"
          title={camera.role === 'before' ? 'Photo at the start' : 'Second photo'}
          hint="Make sure the whole screen of your computer is in the picture."
          onClose={() => setCamera(null)}
          onCapture={(photo) => void takePairPhoto(camera.role, photo)}
          onFile={(file) => void takePairPhoto(camera.role, file)}
        />
      )}
    </article>
  );
}

interface OcrState {
  status: 'reading' | 'filled' | 'failed' | 'error';
  source?: 'camera' | 'photo';
  numbers?: string[];
  values?: string[] | null;
}

function CalibrationPanel(props: {
  cellCount: CellCount;
  phase: 'air' | 'oxygen' | 'both';
  value: CellCalibrationValue;
  readOnly: boolean;
  onChange(value: CellCalibrationValue): void;
  photos: PhotoRef[];
  ocr: Partial<Record<'air' | 'oxygen', OcrState>>;
  onScan?: (phase: 'air' | 'oxygen') => void;
  onRemovePhoto?: (fileId: string) => void;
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
      <span className="muted small">
        Record the millivolt values for the later cell linearity confirmation
        {props.onScan ? ', or let the camera read them from your computer.' : '.'}
      </span>
      {phases.map((phase) => {
        const state = props.ocr[phase];
        const phasePhotos = props.photos.filter((p) => p.role === 'screen' && (p.phase ?? phase) === phase);
        return (
          <div key={phase} className="stack-sm">
            <div className="hstack spread">
              <span className="tiny strong muted">{phase === 'air' ? 'Air calibration (21% O2)' : 'Oxygen calibration (100% O2)'}</span>
              {props.onScan && (
                <button
                  type="button"
                  className="btn tinted sm"
                  disabled={state?.status === 'reading'}
                  aria-label={`Read ${phase} millivolts with the camera`}
                  onClick={() => props.onScan!(phase)}
                >
                  <ScanLine size={17} /> {state?.status === 'reading' ? 'Reading…' : 'Scan'}
                </button>
              )}
            </div>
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
            {(() => {
              const out = millivoltsOutOfRange(props.value[phase], phase);
              if (!out.length) return null;
              const { min, max } = MILLIVOLT_RANGE[phase];
              return (
                <div className="callout warning" role="status">
                  <TriangleAlert size={16} />
                  <span>
                    {out.join(', ')} {out.length === 1 ? 'is' : 'are'} outside the expected{' '}
                    {phase === 'air' ? `${min}–${max} mV in air` : `range: above ${min} mV in oxygen`}. Check the value and the cell
                    before diving.
                  </span>
                </div>
              );
            })()}
            {state?.status === 'reading' && (
              <span className="muted small inline-icon">
                <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> Reading the numbers from the photo… The
                first time takes a little longer.
              </span>
            )}
            {state?.status === 'filled' && (
              <div className="callout warning ocr-result" role="status">
                <TriangleAlert size={16} />
                <span>
                  Filled in from the {state.source ?? 'photo'}: <strong>{state.values?.join(' · ')}</strong>. Check them against your computer before
                  confirming.
                </span>
              </div>
            )}
            {state?.status === 'failed' && (
              <div className="callout neutral ocr-result" role="status">
                <span>
                  Couldn&apos;t find {props.cellCount} {phase === 'air' ? 'air' : 'oxygen'} millivolt values in the photo
                  {state.numbers?.length ? ` (saw ${state.numbers.slice(0, 8).join(', ')})` : ''}. The photo is saved; type the
                  values in.
                </span>
              </div>
            )}
            {phasePhotos.length > 0 && (
              <div className="photo-strip">
                {phasePhotos.map((p) => (
                  <PhotoThumb
                    key={p.fileId}
                    photo={p}
                    caption={phase === 'air' ? 'Air mV' : 'O2 mV'}
                    onRemove={props.onRemovePhoto ? () => props.onRemovePhoto!(p.fileId) : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Live "mm:ss" since a moment, refreshed every second. */
function useElapsed(since: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [since]);
  return since ? Math.max(0, (now - new Date(since).getTime()) / 1000) : 0;
}

const clock = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Optional before/after photos for a pressure check: a first photo of the
 * computer, a countdown, then a second photo to show the loop held.
 */
function PhotoPairPanel(props: {
  config: PhotoPairConfig;
  photos: PhotoRef[];
  onTake?: (role: 'before' | 'after') => void;
  busy: 'before' | 'after' | null;
  onRemove?: (fileId: string) => void;
}) {
  const before = props.photos.find((p) => p.role === 'before') ?? null;
  const after = [...props.photos].reverse().find((p) => p.role === 'after') ?? null;
  const busy = props.busy;
  const wait = props.config.waitMinutes * 60;
  const elapsed = useElapsed(before && !after ? before.takenAt : null);
  const remaining = wait - elapsed;
  const vibrated = useRef(false);

  useEffect(() => {
    if (before && !after && remaining <= 0 && !vibrated.current) {
      vibrated.current = true;
      navigator.vibrate?.([200, 100, 200]);
    }
  }, [before, after, remaining]);

  if (!props.onTake && !before && !after) return null;

  const gap = photoPairSeconds(props.photos);

  return (
    <div className="panel stack-sm">
      <div className="hstack spread">
        <strong className="small inline-icon">
          <Camera size={16} /> Before / after photos
        </strong>
        <span className="tiny muted">optional</span>
      </div>
      {!before && props.onTake && (
        <span className="muted small">
          Take a photo of your computer at the start of the check, and a second one {props.config.waitMinutes} min later.
        </span>
      )}
      <div className="grid-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className={`photo-slot ${before ? 'filled' : ''}`}>
          <span className="tiny strong muted">1. At the start</span>
          {before ? (
            <PhotoThumb photo={before} caption="Before" onRemove={props.onRemove ? () => props.onRemove!(before.fileId) : undefined} />
          ) : (
            props.onTake && (
              <button type="button" className="btn tinted sm" aria-label="Take the first photo" disabled={busy !== null} onClick={() => props.onTake!('before')}>
                <Camera size={17} /> {busy === 'before' ? 'Saving…' : 'Photo'}
              </button>
            )
          )}
        </div>
        <div className={`photo-slot ${after ? 'filled' : ''}`}>
          <span className="tiny strong muted">2. After {props.config.waitMinutes} min</span>
          {after ? (
            <PhotoThumb photo={after} caption="After" onRemove={props.onRemove ? () => props.onRemove!(after.fileId) : undefined} />
          ) : before && props.onTake ? (
            <>
              <span className={`countdown small ${remaining <= 0 ? 'success-text' : ''}`}>
                <Timer size={14} style={{ verticalAlign: -2 }} /> {remaining > 0 ? `Wait ${clock(remaining)}` : 'Take it now'}
              </span>
              <button
                type="button"
                className={`btn sm ${remaining <= 0 ? 'primary' : 'surface'}`}
                aria-label="Take the second photo"
                disabled={busy !== null}
                onClick={() => props.onTake!('after')}
              >
                <Camera size={17} /> {busy === 'after' ? 'Saving…' : 'Photo'}
              </button>
            </>
          ) : (
            <span className="subtle tiny">{props.onTake ? 'After the first photo' : 'No photo'}</span>
          )}
        </div>
      </div>
      {gap !== null && (
        <span className={`small ${gap < wait ? 'warning-text' : 'muted'}`}>
          {formatDuration(gap)} between the photos
          {gap < wait ? ` (less than the ${props.config.waitMinutes} min in the checklist)` : ''}.
        </span>
      )}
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
