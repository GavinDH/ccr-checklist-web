import { isChecklistEnabled } from '../lib/settings';
import { useEffect, useState } from 'react';
import { Check, Footprints, ListChecks, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp, useDiverName } from '../AppContext';
import { Loading, PageHeader } from '../components/ui';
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
    .filter((c): c is NonNullable<typeof c> => !!c && isChecklistEnabled(settings, c.id));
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
    <>
      <PageHeader back={href({ name: 'home' })} title="New checklist" subtitle="Choose your unit and how you want to work through the checks." />

      <section className="group">
        <h2 className="group-title">Rebreather</h2>
        <div className="choices">
          {enabled.map((c) => (
            <Choice
              key={c.id}
              name="checklist"
              checked={selected.id === c.id}
              onSelect={() => setChecklistId(c.id)}
              title={c.rebreather || c.name}
              description={`${c.items.length} checks${c.rebreather && c.name !== c.rebreather ? ` · ${c.name}` : ''}`}
            />
          ))}
        </div>
      </section>

      <section className="group">
        <h2 className="group-title">Mode</h2>
        <div className="choices">
          <Choice
            name="mode"
            checked={mode === 'guided'}
            onSelect={() => setMode('guided')}
            icon={<Footprints size={20} />}
            title="Guided"
            description="One enforced step at a time."
          />
          <Choice
            name="mode"
            checked={mode === 'regular'}
            onSelect={() => setMode('regular')}
            icon={<ListChecks size={20} />}
            title="Regular"
            description="Full checklist, any order."
          />
        </div>
      </section>

      <p className="muted small" style={{ padding: '0 6px' }}>
        Diver: <strong>{diver || '—'}</strong>. The session is saved to Drive as soon as it begins.
      </p>

      <div className="footer-action">
        <button className="btn primary lg block" disabled={starting} onClick={() => void begin()}>
          <Play size={20} fill="currentColor" /> {starting ? 'Starting…' : 'Begin Session'}
        </button>
      </div>
    </>
  );
}

function Choice(props: {
  name: string;
  checked: boolean;
  onSelect(): void;
  title: string;
  description: string;
  icon?: ReactNode;
}) {
  return (
    <label className={`choice ${props.checked ? 'selected' : ''}`}>
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onSelect} />
      {props.icon && <span className="row-icon tone-accent">{props.icon}</span>}
      <span className="row-text">
        <span className="row-label">{props.title}</span>
        <span className="row-desc">{props.description}</span>
      </span>
      <span className="choice-check">{props.checked && <Check size={15} strokeWidth={3} />}</span>
    </label>
  );
}
