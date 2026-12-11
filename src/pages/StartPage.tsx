import { useEffect, useState } from 'react';
import { useApp, useDiverName } from '../AppContext';
import { Loading } from '../components/ui';
import { useLoad } from '../hooks';
import { newSession } from '../lib/sessions';
import type { ChecklistMode } from '../lib/types';
import { href, navigate } from '../router';

/** Mirrors the native "Start a checklist" screen: pick a rebreather and an execution mode. */
export function StartPage() {
  const { store, settings, reportError } = useApp();
  const diver = useDiverName();
  const { data: files, loading } = useLoad(() => store.listChecklists(), [store]);
  const [checklistId, setChecklistId] = useState<string>('');
  const [mode, setMode] = useState<ChecklistMode>('guided');
  const [starting, setStarting] = useState(false);

  const enabled = (files ?? [])
    .map((f) => f.checklist)
    .filter((c): c is NonNullable<typeof c> => !!c && settings.enabledChecklists.includes(c.id));
  const selected = enabled.find((c) => c.id === checklistId) ?? enabled[0];
  const noneEnabled = !loading && !!files && !selected;

  useEffect(() => {
    if (noneEnabled) {
      navigate({ name: 'checklists', message: 'Please select your CCR checklist/rebreather first.' }, { replace: true });
    }
  }, [noneEnabled]);

  if (loading || !files || !selected) return <Loading label="Loading checklists…" />;

  const begin = async () => {
    setStarting(true);
    try {
      const session = await store.saveSession(
        newSession({ checklist: selected, mode, diver, cellDeviationThreshold: settings.cellDeviationThreshold }),
      );
      navigate({ name: 'session', id: session.id }, { replace: true });
    } catch (e) {
      reportError(e);
      setStarting(false);
    }
  };

  return (
    <div className="stack page-with-footer">
      <div className="page-head">
        <div>
          <h1>Start a checklist</h1>
          <p className="muted">Choose a unit and execution mode before beginning the timestamped session.</p>
        </div>
        <a className="btn small ghost" href={href({ name: 'home' })}>
          ← Back
        </a>
      </div>

      <fieldset className="card stack-sm">
        <legend>Rebreather</legend>
        {enabled.map((c) => (
          <label key={c.id} className="radio">
            <input type="radio" name="checklist" checked={selected.id === c.id} onChange={() => setChecklistId(c.id)} />
            <span>
              {c.rebreather || c.name} • {c.items.length} checks
              {c.rebreather && c.name !== c.rebreather && <span className="muted small"> — {c.name}</span>}
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="card stack-sm">
        <legend>Execution mode</legend>
        <label className="radio">
          <input type="radio" name="mode" checked={mode === 'guided'} onChange={() => setMode('guided')} />
          <span>Guided: one enforced step at a time</span>
        </label>
        <label className="radio">
          <input type="radio" name="mode" checked={mode === 'regular'} onChange={() => setMode('regular')} />
          <span>Regular: full checklist, any order</span>
        </label>
      </fieldset>

      <p className="muted small">
        Diver: <strong>{diver || '—'}</strong> (change in Settings). The session is saved to the Sessions folder as soon
        as it begins.
      </p>

      <div className="footer-action">
        <button className="btn primary xl" disabled={starting} onClick={() => void begin()}>
          {starting ? 'Starting…' : '▶ Begin Session'}
        </button>
      </div>
    </div>
  );
}
