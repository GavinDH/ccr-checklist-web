import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { ArrowDown, ArrowUp, Code, Eye, ListChecks, Plus, Save, Trash2 } from 'lucide-react';
import { Group, Loading, PageHeader, Segmented, Toggle } from '../components/ui';
import { normalizeChecklist, parseChecklistJson, serializeChecklist, slugify } from '../lib/checklists';
import type { CellCount, ChecklistDefinition, ChecklistItemDefinition, ChecklistItemInput } from '../lib/types';
import { href, navigate } from '../router';

function createEmptyChecklist(author: string): ChecklistDefinition {
  return {
    id: 'new-checklist',
    name: 'New CCR checklist',
    description: '',
    rebreather: '',
    version: '1',
    author,
    updatedAt: new Date().toISOString(),
    items: [],
  };
}

function createEmptyItem(index: number): ChecklistItemDefinition {
  return {
    id: `check-${index + 1}`,
    title: 'New checklist item',
    detail: '',
    criticality: 'standard',
    expectedAction: '',
    notesEnabled: true,
  };
}

type ItemKind = 'check' | 'calibration' | 'linearity' | 'input';

function itemKind(item: ChecklistItemDefinition): ItemKind {
  if (item.cellCalibration?.enabled) return 'calibration';
  if (item.linearityCheck?.enabled) return 'linearity';
  if (item.input && item.input.type !== 'none') return 'input';
  return 'check';
}

/**
 * Checklist editor — the web counterpart of the native "Checklist Admin".
 * Saves the definition as JSON into the Checklists folder of the user's Drive.
 */
export function ChecklistEditPage({ fileId }: { fileId: string | null }) {
  const { store, userName, reportError, settings, updateSettings } = useApp();
  const [draft, setDraft] = useState<ChecklistDefinition | null>(fileId ? null : createEmptyChecklist(userName));
  const [selected, setSelected] = useState(0);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [originalId, setOriginalId] = useState<string | null>(null);

  useEffect(() => {
    if (!fileId) return;
    let cancelled = false;
    store
      .listChecklists()
      .then((files) => {
        const file = files.find((f) => f.id === fileId);
        if (!file?.checklist) throw new Error(file?.error ?? 'Checklist not found. It may have been moved or deleted in Drive.');
        if (!cancelled) {
          setDraft(file.checklist);
          setOriginalId(file.checklist.id);
        }
      })
      .catch(reportError);
    return () => {
      cancelled = true;
    };
  }, [fileId, store, reportError]);

  if (!draft) return <Loading label="Loading checklist…" />;

  const update = (patch: Partial<ChecklistDefinition>) => {
    setDraft({ ...draft, ...patch });
    setMessage(null);
  };
  const updateItem = (index: number, patch: Partial<ChecklistItemDefinition>) =>
    update({ items: draft.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) });

  const addItem = () => {
    update({ items: [...draft.items, createEmptyItem(draft.items.length)] });
    setSelected(draft.items.length);
  };
  const removeItem = (index: number) => {
    update({ items: draft.items.filter((_, i) => i !== index) });
    setSelected((cur) => Math.max(0, Math.min(cur >= index ? cur - 1 : cur, draft.items.length - 2)));
  };
  const moveItem = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.items.length) return;
    const items = [...draft.items];
    const [item] = items.splice(index, 1);
    items.splice(target, 0, item);
    update({ items });
    setSelected((cur) => (cur === index ? target : cur === target ? index : cur));
  };

  const toggleJson = () => {
    if (!jsonMode) {
      setJsonText(serializeChecklist(draft));
      setJsonMode(true);
      return;
    }
    try {
      setDraft(parseChecklistJson(jsonText, draft.id));
      setJsonMode(false);
      setMessage(null);
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  const save = async () => {
    setMessage(null);
    setSaving(true);
    try {
      const source = jsonMode ? parseChecklistJson(jsonText, draft.id) : draft;
      if (!slugify(source.id || source.name) || !source.name.trim()) throw new Error('Checklist id and name are required.');
      if (source.items.length === 0) throw new Error('Add at least one checklist item.');
      const content = normalizeChecklist(
        {
          ...source,
          id: slugify(source.id || source.name),
          name: source.name.trim(),
          description: source.description.trim(),
          rebreather: source.rebreather.trim(),
          version: source.version.trim() || '1',
          author: source.author.trim(),
          updatedAt: new Date().toISOString(),
        },
        source.id,
      );
      const savedId = await store.saveChecklist(fileId, content);
      // Keep the checklist enabled if its id was renamed.
      if (originalId && originalId !== content.id && settings.enabledChecklists.includes(originalId)) {
        await updateSettings({
          enabledChecklists: settings.enabledChecklists.map((x) => (x === originalId ? content.id : x)),
        });
      }
      setDraft(content);
      setOriginalId(content.id);
      if (jsonMode) setJsonText(serializeChecklist(content));
      setMessage({ ok: true, text: `Checklist saved to Drive as ${content.id}.json.` });
      if (!fileId) navigate({ name: 'checklist-edit', fileId: savedId }, { replace: true });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
      reportError(e);
    } finally {
      setSaving(false);
    }
  };

  const item = draft.items[selected] ?? null;

  return (
    <>
      <PageHeader
        back={href({ name: 'checklists' })}
        title={fileId ? 'Edit checklist' : 'New checklist'}
        subtitle="Saved as a JSON file in the Checklists folder of your Drive."
        actions={
          <button className="btn sm surface" onClick={toggleJson}>
            {jsonMode ? <ListChecks size={16} /> : <Code size={16} />} {jsonMode ? 'Form' : 'JSON'}
          </button>
        }
      />

      {jsonMode ? (
        <textarea className="json-source" spellCheck={false} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
      ) : (
        <>
          <Group title="Details">
            <div className="row-block" style={{ gap: 14 }}>
              <div className="grid-2">
                <Field label="Name" value={draft.name} placeholder="Kiss Sidewinder Protec" onChange={(name) => update({ name })} />
                <Field label="Rebreather" value={draft.rebreather} placeholder="Kiss Sidewinder" onChange={(rebreather) => update({ rebreather })} />
                <Field label="Checklist id" value={draft.id} placeholder="kiss-sidewinder-pre-dive" onChange={(id) => update({ id: slugify(id) })} />
                <Field label="Version" value={draft.version} placeholder="2026.1" onChange={(version) => update({ version })} />
                <Field label="Author" value={draft.author} onChange={(author) => update({ author })} />
              </div>
              <Field label="Description" value={draft.description} multiline onChange={(description) => update({ description })} />
            </div>
          </Group>

          <section className="group">
            <div className="hstack spread" style={{ padding: '0 6px 8px' }}>
              <h2 className="group-title" style={{ padding: 0 }}>
                Items · {draft.items.length}
              </h2>
              <button className="btn sm tinted" onClick={addItem}>
                <Plus size={16} /> Add item
              </button>
            </div>
            <div className="group-body">
              {draft.items.length === 0 ? (
                <div className="row-block muted">No checklist items yet. Add the first one.</div>
              ) : (
                <ol className="item-list">
                  {draft.items.map((it, index) => (
                    <li key={`${it.id}-${index}`} className={index === selected ? 'selected' : ''}>
                      <button className="item-pick" onClick={() => setSelected(index)} aria-current={index === selected}>
                        <span className={`step ${index === selected ? 'current' : ''}`}>{index + 1}</span>
                        <span className="row-text">
                          <span className="row-label ellipsis">{it.title || 'Untitled item'}</span>
                          <span className="row-desc ellipsis">
                            {kindLabel(itemKind(it))}
                            {it.criticality === 'critical' && ' · critical'}
                          </span>
                        </span>
                      </button>
                      <button className="icon-btn" disabled={index === 0} onClick={() => moveItem(index, -1)} aria-label="Move up">
                        <ArrowUp size={17} />
                      </button>
                      <button
                        className="icon-btn"
                        disabled={index === draft.items.length - 1}
                        onClick={() => moveItem(index, 1)}
                        aria-label="Move down"
                      >
                        <ArrowDown size={17} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>

          {item && (
            <ItemEditor
              key={selected}
              index={selected}
              item={item}
              onChange={(patch) => updateItem(selected, patch)}
              onRemove={() => removeItem(selected)}
            />
          )}

          <section className="group">
            <h2 className="group-title inline-icon">
              <Eye size={14} /> Preview
            </h2>
            <div className="card stack-sm">
              <div className="stack-xs">
                <strong>{draft.name || 'Untitled checklist'}</strong>
                <span className="muted small">
                  {[draft.rebreather || 'No rebreather', `${draft.items.length} checks`, draft.version && `v${draft.version}`]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {draft.description && <p className="muted small">{draft.description}</p>}
              </div>
              <ol className="preview-list">
                {draft.items.map((it, index) => (
                  <li key={`p-${it.id}-${index}`}>
                    <span className={`step ${it.criticality === 'critical' ? 'critical' : ''}`}>{index + 1}</span>
                    <div>
                      <strong className="small">{it.title || 'Untitled item'}</strong>
                      {it.detail && <div className="muted small">{it.detail}</div>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        </>
      )}

      {message && (
        <div className={`callout ${message.ok ? 'success' : 'danger'}`} style={{ marginTop: 16 }}>
          {message.text}
        </div>
      )}

      <div className="footer-action">
        <button className="btn primary lg block" disabled={saving} onClick={() => void save()}>
          <Save size={20} /> {saving ? 'Saving…' : 'Save to Drive'}
        </button>
      </div>
    </>
  );
}

function kindLabel(kind: ItemKind): string {
  return { check: 'Check', calibration: 'Cell millivolts', linearity: 'Linearity check', input: 'Value' }[kind];
}

function Field(props: {
  label: string;
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  multiline?: boolean;
}) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.multiline ? (
        <textarea rows={3} value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      )}
    </label>
  );
}

function ItemEditor(props: {
  index: number;
  item: ChecklistItemDefinition;
  onChange(patch: Partial<ChecklistItemDefinition>): void;
  onRemove(): void;
}) {
  const { item, onChange } = props;
  const kind = itemKind(item);
  const cellCount: CellCount = item.cellCalibration?.cellCount ?? item.linearityCheck?.cellCount ?? 3;
  const groupId = item.cellCalibration?.groupId ?? item.linearityCheck?.groupId ?? 'cells';

  const setKind = (next: ItemKind) => {
    const patch: Partial<ChecklistItemDefinition> = { cellCalibration: undefined, linearityCheck: undefined, input: undefined };
    if (next === 'calibration') patch.cellCalibration = { enabled: true, cellCount, groupId, phase: 'air' };
    if (next === 'linearity') patch.linearityCheck = { enabled: true, cellCount, groupId };
    if (next === 'input') patch.input = { type: 'number', label: 'Value' };
    onChange(patch);
  };
  const setInput = (patch: Partial<ChecklistItemInput>) => onChange({ input: { ...(item.input ?? { type: 'text' }), ...patch } });

  return (
    <section className="group">
      <div className="hstack spread" style={{ padding: '0 6px 8px' }}>
        <h2 className="group-title" style={{ padding: 0 }}>
          Item {props.index + 1}
        </h2>
        <button className="btn sm ghost danger" onClick={props.onRemove}>
          <Trash2 size={16} /> Remove
        </button>
      </div>
      <div className="card stack" style={{ gap: 14 }}>
      <div className="grid-2">
        <Field label="Item id" value={item.id} onChange={(id) => onChange({ id: slugify(id) })} />
        <Field label="Title" value={item.title} onChange={(title) => onChange({ title })} />
      </div>
      <Field label="Detail" value={item.detail} multiline onChange={(detail) => onChange({ detail })} />
      <Field label="Expected action" value={item.expectedAction ?? ''} multiline onChange={(expectedAction) => onChange({ expectedAction })} />

      <div className="field">
        <span>Criticality</span>
        <Segmented
          label="Criticality"
          value={item.criticality}
          onChange={(criticality) => onChange({ criticality })}
          options={[
            { value: 'standard', label: 'Standard' },
            { value: 'critical', label: 'Critical' },
          ]}
        />
      </div>

      <div className="field">
        <span>Item type</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as ItemKind)}>
          {(['check', 'calibration', 'linearity', 'input'] as const).map((k) => (
            <option key={k} value={k}>
              {kindLabel(k)}
            </option>
          ))}
        </select>
      </div>

      {(kind === 'calibration' || kind === 'linearity') && (
        <div className="grid-3">
          <label className="field">
            <span>Cells</span>
            <select
              value={cellCount}
              onChange={(e) => {
                const n = Number(e.target.value) as CellCount;
                if (item.cellCalibration) onChange({ cellCalibration: { ...item.cellCalibration, cellCount: n } });
                if (item.linearityCheck) onChange({ linearityCheck: { ...item.linearityCheck, cellCount: n } });
              }}
            >
              <option value={3}>3</option>
              <option value={4}>4</option>
              <option value={5}>5</option>
            </select>
          </label>
          <label className="field">
            <span>Group id</span>
            <input
              value={groupId}
              onChange={(e) => {
                const g = slugify(e.target.value) || 'cells';
                if (item.cellCalibration) onChange({ cellCalibration: { ...item.cellCalibration, groupId: g } });
                if (item.linearityCheck) onChange({ linearityCheck: { ...item.linearityCheck, groupId: g } });
              }}
            />
          </label>
          {item.cellCalibration && (
            <label className="field">
              <span>Phase</span>
              <select
                value={item.cellCalibration.phase}
                onChange={(e) =>
                  onChange({
                    cellCalibration: { ...item.cellCalibration!, phase: e.target.value as 'air' | 'oxygen' | 'both' },
                  })
                }
              >
                <option value="air">Air (low mV)</option>
                <option value="oxygen">Oxygen (high mV)</option>
                <option value="both">Both</option>
              </select>
            </label>
          )}
        </div>
      )}
      {kind !== 'check' && kind !== 'input' && (
        <span className="muted small">
          Calibration and linearity items with the same group id are linked: the linearity check compares the air and
          oxygen millivolts recorded in that group.
        </span>
      )}

      {kind === 'input' && item.input && (
        <div className="grid-3">
          <label className="field">
            <span>Input type</span>
            <select value={item.input.type} onChange={(e) => setInput({ type: e.target.value as ChecklistItemInput['type'] })}>
              <option value="number">Number</option>
              <option value="text">Text</option>
              <option value="choice">Choice</option>
            </select>
          </label>
          <Field label="Label" value={item.input.label ?? ''} onChange={(label) => setInput({ label })} />
          <Field label="Unit" value={item.input.unit ?? ''} onChange={(unit) => setInput({ unit })} />
          {item.input.type === 'choice' && (
            <Field
              label="Options (comma separated)"
              value={(item.input.options ?? []).join(', ')}
              onChange={(v) => setInput({ options: v.split(',').map((o) => o.trim()).filter(Boolean) })}
            />
          )}
        </div>
      )}

      <div className="hstack spread nowrap">
        <div>
          <strong className="small">Before / after photos</strong>
          <div className="muted small">Optional photo at the start and again after a wait, e.g. for a negative or positive check.</div>
        </div>
        <Toggle
          label="Before / after photos"
          checked={Boolean(item.photoPair?.enabled)}
          onChange={(on) => onChange({ photoPair: on ? { enabled: true, waitMinutes: item.photoPair?.waitMinutes ?? 2 } : undefined })}
        />
      </div>
      {item.photoPair?.enabled && (
        <label className="field">
          <span>Minutes between the photos</span>
          <input
            inputMode="decimal"
            value={String(item.photoPair.waitMinutes)}
            onChange={(e) => {
              const n = Number(e.target.value.replace(',', '.'));
              if (Number.isFinite(n) && n > 0 && n <= 60) onChange({ photoPair: { enabled: true, waitMinutes: n } });
            }}
          />
        </label>
      )}

      <div className="hstack spread nowrap">
        <div>
          <strong className="small">Notes field</strong>
          <div className="muted small">Allow notes for this item.</div>
        </div>
        <Toggle label="Notes field" checked={Boolean(item.notesEnabled)} onChange={(notesEnabled) => onChange({ notesEnabled })} />
      </div>
      </div>
    </section>
  );
}
