import { useEffect, useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import {
  formatKg,
  leadTotals,
  locationDef,
  locationsFor,
  newId,
  SIDE_LABEL,
  STATUS_TEXT,
  type LeadPlacement,
  type SetupConfig,
  type SetupStatus,
  type Side,
} from '../lib/setups';
import { Segmented } from './ui';

const STATUS_CLASS: Record<SetupStatus, string> = {
  balanced: 'status-completed',
  'needs-work': 'status-ongoing',
  untested: 'status-abandoned',
  changed: 'status-changed',
};

export function SetupStatusPill({ status }: { status: SetupStatus }) {
  return (
    <span className={`pill ${STATUS_CLASS[status]}`}>
      <span className="dot" aria-hidden />
      {STATUS_TEXT[status]}
    </span>
  );
}

/** Left / centre / right split with a meter that shows which side is heavier. */
export function BalanceMeter({ lead }: { lead: LeadPlacement[] }) {
  const t = leadTotals(lead);
  const diff = Math.round((t.right - t.left) * 10) / 10;
  const span = Math.max(t.left, t.right, 1);
  const offset = Math.max(-1, Math.min(1, diff / span)) * 50;
  return (
    <div className="balance">
      <div className="balance-cols">
        {(['left', 'center', 'right'] as const).map((side) => (
          <div key={side} className="balance-col">
            <span className="balance-kg">{formatKg(t[side])}</span>
            <span className="tiny muted">{SIDE_LABEL[side]}</span>
          </div>
        ))}
      </div>
      <div className="balance-track" aria-hidden>
        <span className="balance-mid" />
        <span className="balance-dot" style={{ left: `${50 + offset}%` }} />
      </div>
      <span className="tiny muted center" style={{ display: 'block' }}>
        {diff === 0 ? 'Left and right are even' : `${formatKg(Math.abs(diff))} heavier on the ${diff > 0 ? 'right' : 'left'}`}
      </span>
    </div>
  );
}

/** Text input for kilograms that tolerates half-typed values like "1." while typing. */
function KgInput(props: { value: number; onChange(kg: number): void; label: string }) {
  const [text, setText] = useState(String(props.value));
  useEffect(() => {
    if (Number(text.replace(',', '.')) !== props.value) setText(String(props.value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.value]);
  return (
    <input
      className="kg-input"
      inputMode="decimal"
      aria-label={props.label}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value.replace(',', '.'));
        if (e.target.value.trim() !== '' && Number.isFinite(n) && n >= 0) props.onChange(n);
      }}
      onBlur={() => setText(String(props.value))}
    />
  );
}

export function KgStepper(props: { value: number; onChange(kg: number): void; label: string; step?: number }) {
  const step = props.step ?? 0.5;
  const set = (n: number) => props.onChange(Math.max(0, Math.round(n * 100) / 100));
  return (
    <div className="stepper">
      <button type="button" className="icon-btn" aria-label={`Less lead: ${props.label}`} onClick={() => set(props.value - step)}>
        <Minus size={18} />
      </button>
      <KgInput value={props.value} onChange={set} label={props.label} />
      <span className="muted small">kg</span>
      <button type="button" className="icon-btn" aria-label={`More lead: ${props.label}`} onClick={() => set(props.value + step)}>
        <Plus size={18} />
      </button>
    </div>
  );
}

export function newPlacement(config: Pick<SetupConfig, 'mount' | 'breathing'>): LeadPlacement {
  const def = locationsFor(config)[0];
  return { id: newId(), location: def.id, side: def.sides[0], kg: 1, note: '' };
}

/** Edits where the lead goes and how much. */
export function LeadEditor(props: {
  lead: LeadPlacement[];
  config: Pick<SetupConfig, 'mount' | 'breathing'>;
  onChange(lead: LeadPlacement[]): void;
}) {
  const { lead, onChange } = props;
  const locations = locationsFor(
    props.config,
    lead.map((p) => p.location),
  );
  const update = (id: string, patch: Partial<LeadPlacement>) =>
    onChange(lead.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const addMirrored = (p: LeadPlacement) => {
    const other: Side = p.side === 'left' ? 'right' : 'left';
    onChange([...lead, { ...p, id: newId(), side: other }]);
  };

  return (
    <div className="stack-sm">
      {lead.length === 0 && <div className="panel muted small">No lead yet. Add where each weight goes.</div>}
      {lead.map((p, index) => {
        const def = locationDef(p.location);
        const hasMirror =
          def.sides.includes('left') &&
          def.sides.includes('right') &&
          p.side !== 'center' &&
          !lead.some((x) => x.location === p.location && x.side === (p.side === 'left' ? 'right' : 'left'));
        return (
          <div key={p.id} className="lead-row">
            <div className="hstack nowrap">
              <select
                aria-label={`Location of weight ${index + 1}`}
                value={p.location}
                onChange={(e) => {
                  const next = locationDef(e.target.value);
                  update(p.id, { location: next.id, side: next.sides.includes(p.side) ? p.side : next.sides[0] });
                }}
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="icon-btn"
                style={{ background: 'transparent', color: 'var(--danger-text)' }}
                aria-label={`Remove weight ${index + 1}`}
                onClick={() => onChange(lead.filter((x) => x.id !== p.id))}
              >
                <Trash2 size={17} />
              </button>
            </div>
            <div className="lead-row-controls">
              {def.sides.length > 1 ? (
                <Segmented
                  label={`Side of weight ${index + 1}`}
                  value={p.side}
                  onChange={(side) => update(p.id, { side })}
                  options={def.sides.map((s) => ({ value: s, label: SIDE_LABEL[s] }))}
                />
              ) : (
                <span className="tag neutral">{SIDE_LABEL[def.sides[0]]}</span>
              )}
              <KgStepper label={`weight ${index + 1}`} value={p.kg} onChange={(kg) => update(p.id, { kg })} />
            </div>
            <input
              className="note-input"
              placeholder={p.location === 'other' ? 'Where exactly?' : 'Note, e.g. 2 × 1 kg blocks (optional)'}
              value={p.note}
              onChange={(e) => update(p.id, { note: e.target.value })}
              aria-label={`Note for weight ${index + 1}`}
            />
            {hasMirror && (
              <button type="button" className="link-btn small" onClick={() => addMirrored(p)}>
                <Plus size={15} /> Same on the {p.side === 'left' ? 'right' : 'left'}
              </button>
            )}
          </div>
        );
      })}
      <button type="button" className="btn tinted block" onClick={() => onChange([...lead, newPlacement(props.config)])}>
        <Plus size={18} /> Add weight
      </button>
      {lead.length > 0 && (
        <div className="panel">
          <div className="hstack spread">
            <strong>Total</strong>
            <strong>{formatKg(leadTotals(lead).total)}</strong>
          </div>
          <BalanceMeter lead={lead} />
        </div>
      )}
    </div>
  );
}
