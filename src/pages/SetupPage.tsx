import { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  CircleAlert,
  ClipboardPen,
  Copy,
  Frown,
  Lightbulb,
  Pencil,
  Plus,
  Smile,
  Trash2,
  Weight,
  Wrench,
} from 'lucide-react';
import { useApp } from '../AppContext';
import { BalanceMeter, LeadEditor, SetupStatusPill } from '../components/setup';
import { EmptyState, Group, Loading, Modal, PageHeader, Row } from '../components/ui';
import { formatDateTime } from '../lib/sessionFile';
import {
  ACCESSORY_LABEL,
  ACCESSORY_POSITION_LABEL,
  BREATHING_LABEL,
  changeLead,
  configTags,
  describeCylinder,
  describePlacement,
  FEEL_LABEL,
  formatKg,
  leadDiff,
  leadTotals,
  logEvaluation,
  MOUNT_LABEL,
  pendingChange,
  sameLead,
  setupStatus,
  SUIT_LABEL,
  WATER_LABEL,
  type DiveSetup,
  type LeadPlacement,
  type SetupHistoryEntry,
  type TrimFeel,
  type Verdict,
} from '../lib/setups';
import { href, navigate } from '../router';

/** One page per setup: current lead, balance, what to change next, and the full history. */
export function SetupPage({ id }: { id: string }) {
  const { store, reportError } = useApp();
  const [setup, setSetup] = useState<DiveSetup | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingLead, setEditingLead] = useState<LeadPlacement[] | null>(null);
  const [reason, setReason] = useState('');
  const [logging, setLogging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    store
      .loadSetup(id)
      .then((s) => !cancelled && setSetup(s))
      .catch((e) => {
        if (cancelled) return;
        setLoadError((e as Error).message);
        reportError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [id, store, reportError]);

  if (loadError) {
    return (
      <>
        <PageHeader back={href({ name: 'setups' })} title="Setup" />
        <EmptyState icon={<CircleAlert size={28} />} title="Setup could not be opened" body={loadError}>
          <a className="btn primary" href={href({ name: 'setups' })}>
            Back to Setups
          </a>
        </EmptyState>
      </>
    );
  }
  if (!setup) return <Loading label="Loading setup…" />;

  const persist = async (next: DiveSetup, message: string) => {
    setSaving(true);
    try {
      await store.saveSetup(next, { checkDuplicates: false });
      setSetup(next);
      setFlash(message);
      return true;
    } catch (e) {
      reportError(e);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const status = setupStatus(setup);
  const next = pendingChange(setup);
  const totals = leadTotals(setup.lead);
  const { config } = setup;

  const startLeadEdit = () => {
    setEditingLead(setup.lead.map((p) => ({ ...p })));
    setReason(next ?? '');
    setFlash(null);
  };

  const saveLead = async () => {
    if (!editingLead) return;
    if (sameLead(setup.lead, editingLead)) {
      setEditingLead(null);
      setFlash('The lead did not change.');
      return;
    }
    if (await persist(changeLead(setup, editingLead, reason), 'Lead change saved. Log your next dive to see if it is balanced.')) {
      setEditingLead(null);
    }
  };

  const remove = async () => {
    if (!confirm(`Move "${setup.name}" and its history? This cannot be undone.`)) return;
    try {
      await store.deleteSetup(setup.id);
      navigate({ name: 'setups' }, { replace: true });
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <>
      <PageHeader back={href({ name: 'setups' })} title={setup.name} subtitle={configTags(config).join(' · ')} />

      <div className="stack" style={{ marginBottom: 22 }}>
        <section className="card" aria-label="Current lead">
          <div className="hstack spread">
            <div>
              <span className="big-number">{formatKg(totals.total)}</span>
              <span className="muted"> lead</span>
            </div>
            <SetupStatusPill status={status} />
          </div>
          <BalanceMeter lead={setup.lead} />
        </section>

        {next && !editingLead && (
          <div className="callout warning next-change">
            <Wrench size={18} />
            <div className="grow stack-xs">
              <strong>Next change to try</strong>
              <span>{next}</span>
              <button className="link-btn small" style={{ color: 'inherit', textDecoration: 'underline' }} onClick={startLeadEdit}>
                Change the lead now
              </button>
            </div>
          </div>
        )}
        {flash && (
          <div className="callout success" role="status">
            {flash}
          </div>
        )}
      </div>

      {editingLead ? (
        <Group title="Change lead">
          <div className="row-block">
            <LeadEditor lead={editingLead} config={config} onChange={setEditingLead} />
            <label className="field">
              <span>Why this change?</span>
              <textarea rows={2} value={reason} placeholder="e.g. feet heavy at the end of the dive" onChange={(e) => setReason(e.target.value)} />
            </label>
            {leadDiff(setup.lead, editingLead).length > 0 && (
              <div className="panel small">
                <strong>Changes</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {leadDiff(setup.lead, editingLead).map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="hstack nowrap">
              <button className="btn block" style={{ flex: 1 }} disabled={saving} onClick={() => setEditingLead(null)}>
                Cancel
              </button>
              <button className="btn primary block" style={{ flex: 1 }} disabled={saving} onClick={() => void saveLead()}>
                {saving ? 'Saving…' : 'Save change'}
              </button>
            </div>
          </div>
        </Group>
      ) : (
        <Group title="Where the lead goes">
          {setup.lead.length === 0 ? (
            <div className="row-block muted small">No lead in this setup.</div>
          ) : (
            setup.lead.map((p) => (
              <Row
                key={p.id}
                icon={<Weight size={18} />}
                iconTone="neutral"
                label={describePlacement(p)}
                description={p.location !== 'other' && p.note ? p.note : undefined}
                trailing={<strong style={{ color: 'var(--text)' }}>{formatKg(p.kg)}</strong>}
              />
            ))
          )}
          <Row icon={<ArrowRightLeft size={18} />} label="Change lead" onClick={startLeadEdit} chevron />
        </Group>
      )}

      <Group title="Configuration">
        <Row label={`${MOUNT_LABEL[config.mount]} · ${BREATHING_LABEL[config.breathing]}`} description={config.unit || undefined} />
        <Row
          label={config.suit.type === 'none' ? 'No exposure suit' : SUIT_LABEL[config.suit.type]}
          description={
            [config.suit.material, config.suit.thickness, config.suit.undergarment && `under: ${config.suit.undergarment}`, config.suit.extras]
              .filter(Boolean)
              .join(' · ') || undefined
          }
          trailing={<span className="small">{WATER_LABEL[config.water]}</span>}
        />
        {config.cylinders.map((c) => (
          <Row key={c.id} label={describeCylinder(c)} />
        ))}
        {config.accessories.map((a) => (
          <Row
            key={a.id}
            icon={<Lightbulb size={18} />}
            iconTone="neutral"
            label={`${ACCESSORY_LABEL[a.kind]}${a.label ? `: ${a.label}` : ''}`}
            description={ACCESSORY_POSITION_LABEL[a.position]}
          />
        ))}
        <Row icon={<Pencil size={18} />} label="Edit configuration" href={href({ name: 'setup-edit', id: setup.id })} chevron />
      </Group>

      {setup.notes.trim() && (
        <Group title="Notes">
          <div className="row-block small" style={{ whiteSpace: 'pre-wrap' }}>
            {setup.notes}
          </div>
        </Group>
      )}

      <Group title={`History · ${setup.history.length}`}>
        <ol className="timeline">
          {[...setup.history].reverse().map((entry) => (
            <HistoryItem key={entry.id} entry={entry} />
          ))}
        </ol>
      </Group>

      <div className="stack-sm" style={{ marginBottom: 8 }}>
        <a className="btn surface block" href={href({ name: 'setup-edit', id: null, from: setup.id })}>
          <Copy size={18} /> Duplicate as a new setup
        </a>
        <button className="btn ghost danger block" onClick={() => void remove()}>
          <Trash2 size={18} /> Delete setup
        </button>
      </div>

      {!editingLead && (
        <div className="footer-action">
          <button className="btn primary lg block" onClick={() => setLogging(true)}>
            <ClipboardPen size={20} /> Log a Dive
          </button>
        </div>
      )}

      {logging && (
        <LogDiveSheet
          saving={saving}
          onClose={() => setLogging(false)}
          onSave={async (entry) => {
            const ok = await persist(
              logEvaluation(setup, entry),
              entry.verdict === 'happy'
                ? 'Logged. This setup is now in your Balanced list.'
                : 'Logged. It stays under Needs tuning until you log a happy dive.',
            );
            if (ok) setLogging(false);
          }}
        />
      )}
    </>
  );
}

function HistoryItem({ entry }: { entry: SetupHistoryEntry }) {
  if (entry.type === 'created') {
    return (
      <li>
        <span className="row-icon tone-neutral">
          <Plus size={18} />
        </span>
        <div>
          <strong className="small">Setup created</strong>
          <div className="tiny muted">{formatDateTime(entry.at)}</div>
          <ul>
            <li>{entry.lead.length ? `${formatKg(leadTotals(entry.lead).total)} lead` : 'No lead'}</li>
          </ul>
        </div>
      </li>
    );
  }
  if (entry.type === 'lead-change') {
    return (
      <li>
        <span className="row-icon tone-accent">
          <ArrowRightLeft size={18} />
        </span>
        <div>
          <strong className="small">
            Lead changed: {formatKg(leadTotals(entry.before).total)} → {formatKg(leadTotals(entry.after).total)}
          </strong>
          <div className="tiny muted">{formatDateTime(entry.at)}</div>
          <ul>
            {entry.reason && <li>Why: {entry.reason}</li>}
            {leadDiff(entry.before, entry.after).map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      </li>
    );
  }
  const happy = entry.verdict === 'happy';
  return (
    <li>
      <span className={`row-icon ${happy ? 'tone-success' : 'tone-warning'}`}>{happy ? <Smile size={18} /> : <Frown size={18} />}</span>
      <div>
        <strong className="small">{happy ? 'Happy with the balance' : 'Not happy yet'}</strong>
        <div className="tiny muted">
          {formatDateTime(entry.at)}
          {entry.site && ` · ${entry.site}`} · {formatKg(leadTotals(entry.lead).total)} lead
        </div>
        <ul>
          {entry.feel.length > 0 && <li>Felt: {entry.feel.map((f) => FEEL_LABEL[f]).join(', ')}</li>}
          {entry.notes && <li>{entry.notes}</li>}
          {entry.nextChange && <li>Want to change: {entry.nextChange}</li>}
        </ul>
      </div>
    </li>
  );
}

function LogDiveSheet(props: {
  saving: boolean;
  onClose(): void;
  onSave(entry: { verdict: Verdict; feel: TrimFeel[]; site: string; notes: string; nextChange: string }): void;
}) {
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [feel, setFeel] = useState<TrimFeel[]>([]);
  const [site, setSite] = useState('');
  const [notes, setNotes] = useState('');
  const [nextChange, setNextChange] = useState('');
  const toggle = (f: TrimFeel) => setFeel((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));

  return (
    <Modal
      title="Log a dive"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!verdict || props.saving}
            onClick={() => verdict && props.onSave({ verdict, feel, site, notes, nextChange })}
          >
            {props.saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="stack-sm" style={{ color: 'var(--text)' }}>
        <span className="field-label">Were you happy with your balance?</span>
        <div className="verdict-pick">
          <button type="button" className="happy" aria-pressed={verdict === 'happy'} onClick={() => setVerdict('happy')}>
            <Smile size={28} /> Happy
          </button>
          <button type="button" className="not-happy" aria-pressed={verdict === 'not-happy'} onClick={() => setVerdict('not-happy')}>
            <Frown size={28} /> Not yet
          </button>
        </div>

        <span className="field-label">How did it feel?</span>
        <div className="chips">
          {(Object.keys(FEEL_LABEL) as TrimFeel[]).map((f) => (
            <button key={f} type="button" className="chip-toggle" aria-pressed={feel.includes(f)} onClick={() => toggle(f)}>
              {FEEL_LABEL[f]}
            </button>
          ))}
        </div>

        <label className="field">
          <span>Dive / site</span>
          <input value={site} placeholder="optional" onChange={(e) => setSite(e.target.value)} />
        </label>
        <label className="field">
          <span>Notes</span>
          <textarea rows={2} value={notes} placeholder="Gas at the end, current, anything unusual…" onChange={(e) => setNotes(e.target.value)} />
        </label>
        {verdict === 'not-happy' && (
          <label className="field">
            <span>What do you want to change?</span>
            <textarea
              rows={2}
              value={nextChange}
              placeholder="e.g. move 0.5 kg from the butt plate to the upper trim pockets"
              onChange={(e) => setNextChange(e.target.value)}
            />
          </label>
        )}
      </div>
    </Modal>
  );
}
