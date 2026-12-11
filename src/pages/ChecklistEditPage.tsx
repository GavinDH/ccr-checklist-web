import { useEffect, useState } from 'react';
import { useApp } from '../AppContext';
import { Loading, Toggle } from '../components/ui';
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
    <div className="stack page-with-footer">
      <div className="page-head">
        <a className="btn icon ghost" href={href({ name: 'checklists' })} aria-label="Back">
          ←
        </a>
        <div className="grow">
          <h1>{fileId ? 'Edit checklist' : 'New checklist'}</h1>
          <p className="muted">Saved as a JSON file in the Checklists folder of your Drive.</p>
        </div>
        <button className="btn small ghost" onClick={toggleJson}>
          {jsonMode ? 'Form editor' : '{ } Edit JSON'}
        </button>
      </div>

      {jsonMode ? (
        <textarea className="json-source" spellCheck={false} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
      ) : (
        <>
          <section className="card stack-sm">
            <h2>Checklist details</h2>
            <div className="grid-2">
              <Field label="Checklist id" value={draft.id} placeholder="kiss-sidewinder-pre-dive" onChange={(id) => update({ id: slugify(id) })} />
              <Field label="Name" value={draft.name} placeholder="Kiss Sidewinder Protec" onChange={(name) => update({ name })} />
              <Field label="Rebreather" value={draft.rebreather} placeholder="Kiss Sidewinder" onChange={(rebreather) => update({ rebreather })} />
              <Field label="Version" value={draft.version} placeholder="2026.1" onChange={(version) => update({ version })} />
              <Field label="Author" value={draft.author} onChange={(author) => update({ author })} />
            </div>
            <Field label="Description" value={draft.description} multiline onChange={(description) => update({ description })} />
          </section>

          <section className="card stack-sm">
            <div className="row spread">
              <h2>Checklist items</h2>
              <button className="btn small primary" onClick={addItem}>
                + Add item
              </button>
            </div>
            {draft.items.length === 0 && <div className="panel muted">No checklist items yet.</div>}
            <ol className="item-list">
              {draft.items.map((it, index) => (
                <li key={`${it.id}-${index}`} className={index === selected ? 'selected' : ''}>
                  <button className="item-pick" onClick={() => setSelected(index)}>
                    <strong>
                      {index + 1}. {it.title || 'Untitled item'}
                    </strong>
                    <span className="muted small ellipsis">
                      {kindLabel(itemKind(it))} · {it.detail || it.id}
                    </span>
                  </button>
                  <button className="btn icon small" disabled={index === 0} onClick={() => moveItem(index, -1)} aria-label="Move up">
                    ↑
                  </button>
                  <button
                    className="btn icon small"
                    disabled={index === draft.items.length - 1}
                    onClick={() => moveItem(index, 1)}
                    aria-label="Move down"
                  >
                    ↓
                  </button>
                </li>
              ))}
            </ol>

            {item && (
              <ItemEditor
                key={selected}
                index={selected}
                item={item}
                onChange={(patch) => updateItem(selected, patch)}
                onRemove={() => removeItem(selected)}
              />
            )}
          </section>

          <section className="card stack-sm">
            <h2>👁 Preview</h2>
            <div>
              <strong className="lg">{draft.name || 'Untitled checklist'}</strong>
              <div className="muted">
                {draft.rebreather || 'No rebreather'} - {draft.items.length} checks - {draft.version || 'No version'}
              </div>
              {draft.description && <p className="muted">{draft.description}</p>}
            </div>
            <ol className="preview-list">
              {draft.items.map((it, index) => (
                <li key={`p-${it.id}-${index}`}>
                  <span className={it.criticality === 'critical' ? 'danger-text strong' : 'muted strong'}>{index + 1}</span>
                  <div>
                    <strong>{it.title || 'Untitled item'}</strong>
                    {it.detail && <div className="muted small">{it.detail}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}

      {message && <div className={`callout ${message.ok ? 'success' : 'danger'}`}>{message.text}</div>}

      <div className="footer-action">
        <button className="btn primary xl" disabled={saving} onClick={() => void save()}>
          {saving ? 'Saving…' : '💾 Save Checklist to Drive'}
        </button>
      </div>
    </div>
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
    <div className="panel stack-sm">
      <div className="row spread">
        <strong>✎ Editing item {props.index + 1}</strong>
        <button className="btn small outline danger" onClick={props.onRemove}>
          🗑 Remove
        </button>
      </div>
      <div className="grid-2">
        <Field label="Item id" value={item.id} onChange={(id) => onChange({ id: slugify(id) })} />
        <Field label="Title" value={item.title} onChange={(title) => onChange({ title })} />
      </div>
      <Field label="Detail" value={item.detail} multiline onChange={(detail) => onChange({ detail })} />
      <Field label="Expected action" value={item.expectedAction ?? ''} multiline onChange={(expectedAction) => onChange({ expectedAction })} />

      <div className="field">
        <span>Criticality</span>
        <div className="segmented">
          {(['standard', 'critical'] as const).map((c) => (
            <button key={c} className={item.criticality === c ? 'active' : ''} onClick={() => onChange({ criticality: c })}>
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span>Item type</span>
        <div className="segmented">
          {(['check', 'calibration', 'linearity', 'input'] as const).map((k) => (
            <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
              {kindLabel(k)}
            </button>
          ))}
        </div>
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

      <div className="row spread">
        <div>
          <strong>Notes field</strong>
          <div className="muted small">Allow notes for this item.</div>
        </div>
        <Toggle label="Notes field" checked={Boolean(item.notesEnabled)} onChange={(notesEnabled) => onChange({ notesEnabled })} />
      </div>
    </div>
  );
}
