import { useState } from 'react';
import { useApp } from '../AppContext';
import { getRootFolderName } from '../config';
import { DEFAULT_SETTINGS, type AppSettings, type ItemStatusDef } from '../lib/types';

export function SettingsPage() {
  const { store, settings, setSettings, reportError, userName, disconnect } = useApp();
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const rootUrl = store.backend.folderUrl('root');

  const patch = (p: Partial<AppSettings>) => {
    setDraft((d) => ({ ...d, ...p }));
    setMessage(null);
  };
  const patchStatus = (i: number, p: Partial<ItemStatusDef>) =>
    patch({ itemStatuses: draft.itemStatuses.map((s, j) => (i === j ? { ...s, ...p } : s)) });

  const save = async () => {
    const ids = draft.itemStatuses.map((s) => s.id.trim());
    if (ids.some((id) => !id || id === 'pending') || new Set(ids).size !== ids.length) {
      setMessage('Every status needs a unique id (and "pending" is reserved).');
      return;
    }
    if (!draft.itemStatuses.length) {
      setMessage('At least one item status is required.');
      return;
    }
    setSaving(true);
    try {
      const clean = { ...draft, itemStatuses: draft.itemStatuses.map((s) => ({ ...s, id: s.id.trim() })) };
      await store.saveSettings(clean);
      setSettings(clean);
      setMessage(store.backend.kind === 'drive' ? 'Saved to settings.json in Drive.' : 'Saved.');
    } catch (e) {
      reportError(e);
    } finally {
      setSaving(false);
    }
  };

  const reloadFromDrive = async () => {
    try {
      const { settings: fresh, error } = await store.loadSettings();
      setDraft(fresh);
      setSettings(fresh);
      setMessage(error ?? 'Reloaded settings.json.');
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="stack">
      <div className="section-head">
        <h1>Settings</h1>
        <div className="row">
          <button className="btn small ghost" onClick={() => void reloadFromDrive()}>
            ↻ Reload from Drive
          </button>
          <button className="btn small primary" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </div>
      {message && <div className="banner">{message}</div>}
      <p className="muted">
        Settings are stored in <code>settings.json</code> in your Drive folder — you can also edit that file directly.
      </p>

      <section className="card stack">
        <label className="field">
          <span>App title</span>
          <input value={draft.appTitle} onChange={(e) => patch({ appTitle: e.target.value })} />
        </label>
        <label className="field">
          <span>Default operator name</span>
          <input
            value={draft.defaultOperator}
            placeholder={userName || 'Your Google account name'}
            onChange={(e) => patch({ defaultOperator: e.target.value })}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.confirmFinishWithPending}
            onChange={(e) => patch({ confirmFinishWithPending: e.target.checked })}
          />{' '}
          Ask for confirmation when finishing a checklist with pending items
        </label>
      </section>

      <section className="card stack">
        <div className="section-head">
          <h2>Item statuses</h2>
          <button className="btn small ghost" onClick={() => patch({ itemStatuses: DEFAULT_SETTINGS.itemStatuses })}>
            Reset to defaults
          </button>
        </div>
        <p className="muted small">
          The buttons shown for every checklist item. <em>Kind</em> decides how a status is counted: <strong>ok</strong>,{' '}
          <strong>problem</strong> or <strong>neutral</strong>. Changing an id does not update existing runs.
        </p>
        <div className="table-wrap">
          <table className="table statuses">
            <thead>
              <tr>
                <th>Icon</th>
                <th>Label</th>
                <th>Id</th>
                <th>Color</th>
                <th>Kind</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.itemStatuses.map((s, i) => (
                <tr key={i}>
                  <td>
                    <input className="icon-input" value={s.icon} onChange={(e) => patchStatus(i, { icon: e.target.value })} />
                  </td>
                  <td>
                    <input value={s.label} onChange={(e) => patchStatus(i, { label: e.target.value })} />
                  </td>
                  <td>
                    <input value={s.id} onChange={(e) => patchStatus(i, { id: e.target.value })} />
                  </td>
                  <td>
                    <input type="color" value={s.color} onChange={(e) => patchStatus(i, { color: e.target.value })} />
                  </td>
                  <td>
                    <select value={s.kind} onChange={(e) => patchStatus(i, { kind: e.target.value as ItemStatusDef['kind'] })}>
                      <option value="ok">ok</option>
                      <option value="problem">problem</option>
                      <option value="neutral">neutral</option>
                    </select>
                  </td>
                  <td className="nowrap">
                    <button
                      className="btn small ghost"
                      disabled={i === 0}
                      title="Move up"
                      onClick={() => {
                        const list = [...draft.itemStatuses];
                        [list[i - 1], list[i]] = [list[i], list[i - 1]];
                        patch({ itemStatuses: list });
                      }}
                    >
                      ↑
                    </button>
                    <button
                      className="btn small ghost danger"
                      title="Remove"
                      onClick={() => patch({ itemStatuses: draft.itemStatuses.filter((_, j) => j !== i) })}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <button
            className="btn small"
            onClick={() =>
              patch({
                itemStatuses: [
                  ...draft.itemStatuses,
                  { id: `status${draft.itemStatuses.length + 1}`, label: 'New status', icon: '🔹', color: '#0969da', kind: 'neutral' },
                ],
              })
            }
          >
            + Add status
          </button>
        </div>
      </section>

      <section className="card stack">
        <h2>Storage</h2>
        {store.backend.kind === 'drive' ? (
          <p>
            Connected to Google Drive as <strong>{userName}</strong>. Folder: <strong>{getRootFolderName()}</strong>{' '}
            {rootUrl && (
              <a href={rootUrl} target="_blank" rel="noreferrer">
                (open in Drive ↗)
              </a>
            )}
          </p>
        ) : (
          <p>Demo mode: everything is stored in this browser only. Sign out and sign in with Google to use Drive.</p>
        )}
        <div>
          <button className="btn small ghost" onClick={disconnect}>
            Sign out / switch folder
          </button>
        </div>
      </section>
    </div>
  );
}
