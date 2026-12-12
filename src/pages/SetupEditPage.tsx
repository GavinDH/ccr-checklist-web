import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useApp } from '../AppContext';
import { LeadEditor } from '../components/setup';
import { Group, Loading, PageHeader, Segmented } from '../components/ui';
import {
  ACCESSORY_LABEL,
  ACCESSORY_POSITION_LABEL,
  configTags,
  cylinder,
  CYLINDER_POSITION_LABEL,
  emptyConfig,
  newId,
  newSetup,
  MOUNT_LABEL,
  ROLE_LABEL,
  typicalCylinders,
  type Accessory,
  type AccessoryKind,
  type AccessoryPosition,
  type Cylinder,
  type CylinderPosition,
  type CylinderRole,
  type DiveSetup,
  type LeadPlacement,
  type SetupConfig,
} from '../lib/setups';
import { href, navigate } from '../router';
import { DuplicateSetupError } from '../storage/ChecklistStore';

const SIZE_SUGGESTIONS = ['AL80', 'AL40', 'AL30', 'S80', 'LP85', '7 L', '10 L', '11 L', '12 L', '15 L', '18 L', '2 L', '3 L', '5.5 L'];
const THICKNESS_SUGGESTIONS = ['3 mm', '5 mm', '7 mm', '5/4 mm', '7/5 mm', '8/7 mm'];
const DRYSUIT_MATERIALS = ['Trilaminate', 'Neoprene', 'Crushed neoprene', 'Cordura'];

/** Suggested name based on the configuration, e.g. "Sidemount CCR · Drysuit · Salt". */
function suggestName(config: SetupConfig): string {
  const [mount, breathing, suit, water] = [...configTags(config), '', '', '', ''];
  const base = `${mount} ${breathing}`.trim();
  const unit = config.unit.trim() ? ` ${config.unit.trim()}` : '';
  return [`${base}${unit}`, suit, water.replace(' water', '')].filter(Boolean).join(' · ');
}

/**
 * Create or edit a setup's configuration. The lead is entered here for a new
 * setup; afterwards it is changed on the setup page so each change is kept in
 * the history.
 */
export function SetupEditPage({ id, from }: { id: string | null; from?: string }) {
  const { store, reportError } = useApp();
  const [original, setOriginal] = useState<DiveSetup | null>(null);
  const [name, setName] = useState('');
  const [config, setConfig] = useState<SetupConfig | null>(id || from ? null : emptyConfig());
  const [lead, setLead] = useState<LeadPlacement[]>([]);
  const [notes, setNotes] = useState('');
  const [cylindersTouched, setCylindersTouched] = useState(Boolean(id || from));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ text: string; matchId?: string } | null>(null);

  useEffect(() => {
    const source = id ?? from;
    if (!source) return;
    let cancelled = false;
    store
      .loadSetup(source)
      .then((s) => {
        if (cancelled) return;
        if (id) {
          setOriginal(s);
          setName(s.name);
        } else {
          setName(`${s.name} (copy)`);
        }
        setConfig(s.config);
        setLead(id ? s.lead : s.lead.map((p) => ({ ...p, id: newId() })));
        setNotes(s.notes);
      })
      .catch(reportError);
    return () => {
      cancelled = true;
    };
  }, [id, from, store, reportError]);

  if (!config) return <Loading label="Loading setup…" />;

  const patch = (p: Partial<SetupConfig>) => {
    setError(null);
    setConfig((c) => {
      const next = { ...c!, ...p };
      if (!cylindersTouched && (p.mount || p.breathing)) next.cylinders = typicalCylinders(next.mount, next.breathing);
      return next;
    });
  };
  const patchSuit = (p: Partial<SetupConfig['suit']>) => patch({ suit: { ...config.suit, ...p } });
  const setCylinders = (cylinders: Cylinder[]) => {
    setCylindersTouched(true);
    patch({ cylinders });
  };
  const updateCylinder = (cid: string, p: Partial<Cylinder>) =>
    setCylinders(config.cylinders.map((c) => (c.id === cid ? { ...c, ...p } : c)));
  const setAccessories = (accessories: Accessory[]) => patch({ accessories });
  const updateAccessory = (aid: string, p: Partial<Accessory>) =>
    setAccessories(config.accessories.map((a) => (a.id === aid ? { ...a, ...p } : a)));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const finalName = name.trim() || suggestName(config);
      const cleanConfig: SetupConfig = { ...config, unit: config.unit.trim() };
      const setup: DiveSetup = original
        ? { ...original, name: finalName, config: cleanConfig, notes, updatedAt: new Date().toISOString() }
        : newSetup(finalName, cleanConfig, lead.filter((p) => p.kg > 0), notes);
      const saved = await store.saveSetup(setup);
      navigate({ name: 'setup', id: saved.id }, { replace: true });
    } catch (e) {
      if (e instanceof DuplicateSetupError) setError({ text: e.message, matchId: e.match.id });
      else {
        setError({ text: (e as Error).message });
        reportError(e);
      }
      setSaving(false);
    }
  };

  const isCcr = config.breathing === 'ccr';
  const suit = config.suit;

  return (
    <>
      <PageHeader
        back={id ? href({ name: 'setup', id }) : href({ name: 'setups' })}
        title={id ? 'Edit setup' : 'New setup'}
        subtitle="One page per unique configuration. Saved as a readable file in the Setups folder of your Drive."
      />

      <Group title="Name">
        <div className="row-block">
          <input
            aria-label="Setup name"
            value={name}
            placeholder={suggestName(config)}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
        </div>
      </Group>

      <Group title="Configuration">
        <div className="row-block" style={{ gap: 14 }}>
          <label className="field">
            <span>Mount</span>
            <select value={config.mount} onChange={(e) => patch({ mount: e.target.value as SetupConfig['mount'] })}>
              {Object.entries(MOUNT_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>Breathing</span>
            <Segmented
              label="Breathing system"
              value={config.breathing}
              onChange={(breathing) => patch({ breathing })}
              options={[
                { value: 'ccr', label: 'CCR' },
                { value: 'open-circuit', label: 'Open circuit' },
              ]}
            />
          </div>
          <label className="field">
            <span>{isCcr ? 'Rebreather' : 'Wing / harness'}</span>
            <input
              value={config.unit}
              placeholder={isCcr ? 'e.g. Kiss Sidewinder' : 'e.g. 18 L wing, steel backplate'}
              onChange={(e) => patch({ unit: e.target.value })}
            />
          </label>
          <div className="field">
            <span>Water</span>
            <Segmented
              label="Water"
              value={config.water}
              onChange={(water) => patch({ water })}
              options={[
                { value: 'salt', label: 'Salt' },
                { value: 'fresh', label: 'Fresh' },
              ]}
            />
          </div>
        </div>
      </Group>

      <Group title="Exposure suit">
        <div className="row-block" style={{ gap: 14 }}>
          <Segmented
            label="Suit type"
            value={suit.type}
            onChange={(type) => patchSuit({ type })}
            options={[
              { value: 'drysuit', label: 'Drysuit' },
              { value: 'wetsuit', label: 'Wetsuit' },
              { value: 'semi-dry', label: 'Semi-dry' },
              { value: 'none', label: 'None' },
            ]}
          />
          {suit.type !== 'none' && (
            <div className="grid-2">
              {suit.type === 'drysuit' && (
                <label className="field">
                  <span>Material</span>
                  <input list="drysuit-materials" value={suit.material} placeholder="Trilaminate" onChange={(e) => patchSuit({ material: e.target.value })} />
                </label>
              )}
              <label className="field">
                <span>Thickness{suit.type === 'drysuit' ? ' (neoprene)' : ''}</span>
                <input list="thicknesses" value={suit.thickness} placeholder={suit.type === 'drysuit' ? 'n/a' : '7 mm'} onChange={(e) => patchSuit({ thickness: e.target.value })} />
              </label>
              {suit.type === 'drysuit' && (
                <label className="field">
                  <span>Undergarment</span>
                  <input value={suit.undergarment} placeholder="e.g. 200 g fleece" onChange={(e) => patchSuit({ undergarment: e.target.value })} />
                </label>
              )}
            </div>
          )}
          <label className="field">
            <span>Extras</span>
            <input value={suit.extras} placeholder="Hood, dry gloves, heated vest…" onChange={(e) => patchSuit({ extras: e.target.value })} />
          </label>
          <datalist id="thicknesses">
            {THICKNESS_SUGGESTIONS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <datalist id="drysuit-materials">
            {DRYSUIT_MATERIALS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
      </Group>

      <Group
        title={`Cylinders · ${config.cylinders.reduce((n, c) => n + c.count, 0)}`}
        footer={!cylindersTouched ? 'Prefilled for this configuration. Adjust to match your gear.' : undefined}
      >
        <div className="row-block">
          {config.cylinders.map((c, i) => (
            <div key={c.id} className="edit-row">
              <div className="hstack nowrap">
                <select aria-label={`Cylinder ${i + 1} use`} value={c.role} onChange={(e) => updateCylinder(c.id, { role: e.target.value as CylinderRole })}>
                  {Object.entries(ROLE_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ background: 'transparent', color: 'var(--danger-text)' }}
                  aria-label={`Remove cylinder ${i + 1}`}
                  onClick={() => setCylinders(config.cylinders.filter((x) => x.id !== c.id))}
                >
                  <Trash2 size={17} />
                </button>
              </div>
              <Segmented
                label={`Cylinder ${i + 1} material`}
                value={c.material}
                onChange={(material) => updateCylinder(c.id, { material })}
                options={[
                  { value: 'steel', label: 'Steel' },
                  { value: 'aluminium', label: 'Aluminium' },
                  { value: 'carbon', label: 'Carbon' },
                ]}
              />
              <div className="grid-2" style={{ gridTemplateColumns: '1fr 96px' }}>
                <label className="field">
                  <span>Size</span>
                  <input list="cylinder-sizes" value={c.size} onChange={(e) => updateCylinder(c.id, { size: e.target.value })} />
                </label>
                <label className="field">
                  <span>Count</span>
                  <select value={c.count} onChange={(e) => updateCylinder(c.id, { count: Number(e.target.value) })}>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span>Where</span>
                <select value={c.position} onChange={(e) => updateCylinder(c.id, { position: e.target.value as CylinderPosition })}>
                  {Object.entries(CYLINDER_POSITION_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ))}
          <button
            type="button"
            className="btn tinted block"
            onClick={() =>
              setCylinders([
                ...config.cylinders,
                cylinder({ role: isCcr ? 'bailout' : 'stage', material: 'aluminium', size: 'AL80', position: 'left' }),
              ])
            }
          >
            <Plus size={18} /> Add cylinder
          </button>
          <datalist id="cylinder-sizes">
            {SIZE_SUGGESTIONS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
      </Group>

      <Group title={`Lights & accessories · ${config.accessories.length}`} footer="Anything that changes your trim: canister lights, reels, cameras, a scooter…">
        <div className="row-block">
          {config.accessories.map((a, i) => (
            <div key={a.id} className="edit-row">
              <div className="hstack nowrap">
                <select aria-label={`Accessory ${i + 1} type`} value={a.kind} onChange={(e) => updateAccessory(a.id, { kind: e.target.value as AccessoryKind })}>
                  {Object.entries(ACCESSORY_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ background: 'transparent', color: 'var(--danger-text)' }}
                  aria-label={`Remove accessory ${i + 1}`}
                  onClick={() => setAccessories(config.accessories.filter((x) => x.id !== a.id))}
                >
                  <Trash2 size={17} />
                </button>
              </div>
              <div className="grid-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <label className="field">
                  <span>Model / detail</span>
                  <input value={a.label} placeholder="optional" onChange={(e) => updateAccessory(a.id, { label: e.target.value })} />
                </label>
                <label className="field">
                  <span>Where</span>
                  <select value={a.position} onChange={(e) => updateAccessory(a.id, { position: e.target.value as AccessoryPosition })}>
                    {Object.entries(ACCESSORY_POSITION_LABEL).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn tinted block"
            onClick={() =>
              setAccessories([
                ...config.accessories,
                {
                  id: newId(),
                  kind: config.accessories.some((a) => a.kind === 'canister-light') ? 'backup-light' : 'canister-light',
                  label: '',
                  position: config.accessories.some((a) => a.kind === 'canister-light') ? 'chest' : 'right-hip',
                },
              ])
            }
          >
            <Plus size={18} /> Add light or accessory
          </button>
        </div>
      </Group>

      {id ? (
        <Group title="Lead">
          <div className="row-block muted small">
            Change the lead on the setup page with <strong>Change lead</strong>, so every change is kept in the history.
          </div>
        </Group>
      ) : (
        <Group title="Lead: where and how much">
          <div className="row-block">
            <LeadEditor lead={lead} config={config} onChange={setLead} />
          </div>
        </Group>
      )}

      <Group title="Notes">
        <div className="row-block">
          <textarea rows={3} value={notes} placeholder="Anything worth remembering about this setup" onChange={(e) => setNotes(e.target.value)} />
        </div>
      </Group>

      {error && (
        <div className="callout danger" role="alert">
          <span>
            {error.text}{' '}
            {error.matchId && (
              <a href={href({ name: 'setup', id: error.matchId })} style={{ color: 'inherit', textDecoration: 'underline', fontWeight: 650 }}>
                Open that setup
              </a>
            )}
          </span>
        </div>
      )}

      <div className="footer-action">
        <button className="btn primary lg block" disabled={saving} onClick={() => void save()}>
          <Save size={20} /> {saving ? 'Saving…' : 'Save Setup'}
        </button>
      </div>
    </>
  );
}
