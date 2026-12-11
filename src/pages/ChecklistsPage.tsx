import { useRef, useState } from 'react';
import { useApp } from '../AppContext';
import { EmptyState, Loading, Toggle } from '../components/ui';
import { useLoad } from '../hooks';
import { parseChecklistJson } from '../lib/checklists';
import { formatDateTime } from '../lib/sessionFile';
import { href } from '../router';

/**
 * Mirrors the native Checklists tab ("Available CCR checklists" with an enable
 * switch per rebreather). Checklists come from the Checklists folder in Drive,
 * so every user can add, import, edit and delete their own. With the
 * `drive.file` scope the app only sees files it created, so files from the
 * user's computer come in through the Import button.
 */
export function ChecklistsPage({ message }: { message?: string }) {
  const { store, settings, updateSettings, reportError } = useApp();
  const { data: files, loading, reload } = useLoad(() => store.listChecklists(), [store]);
  const folderUrl = store.backend.folderUrl('checklists');
  const enabled = new Set(settings.enabledChecklists);
  const fileInput = useRef<HTMLInputElement>(null);
  const [importMessage, setImportMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const importFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const done: string[] = [];
    const failed: string[] = [];
    for (const file of Array.from(list)) {
      try {
        const checklist = parseChecklistJson(await file.text(), file.name.replace(/\.json$/i, ''));
        if (checklist.items.length === 0) throw new Error('it has no checklist items');
        await store.saveChecklist(null, { ...checklist, updatedAt: new Date().toISOString() });
        done.push(checklist.name);
      } catch (e) {
        failed.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (fileInput.current) fileInput.current.value = '';
    setImportMessage({
      ok: failed.length === 0,
      text: [done.length ? `Imported: ${done.join(', ')}.` : '', failed.length ? `Not imported — ${failed.join('; ')}` : '']
        .filter(Boolean)
        .join(' '),
    });
    await reload();
  };

  const setEnabled = (id: string, on: boolean) => {
    const next = settings.enabledChecklists.filter((x) => x !== id);
    if (on) next.push(id);
    void updateSettings({ enabledChecklists: next });
  };

  const remove = async (fileId: string, name: string, checklistId?: string) => {
    if (!confirm(`Move "${name}" to the Google Drive trash? Past sessions keep their own copy of the checklist.`)) return;
    try {
      await store.deleteChecklist(fileId);
      if (checklistId && enabled.has(checklistId)) setEnabled(checklistId, false);
      await reload();
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="stack">
      {message && <div className="callout warning">{message}</div>}
      <div className="page-head">
        <div>
          <h1>Available CCR checklists</h1>
          <p className="muted">
            Enable the rebreather checklist you intend to use. Checklists are JSON files in the <strong>Checklists</strong>{' '}
            folder of your Drive. Create your own with <em>New checklist</em>, or add a <code>.json</code> file from
            your computer with <em>Import</em>.
          </p>
        </div>
        <div className="row">
          {folderUrl && (
            <a className="btn small ghost" href={folderUrl} target="_blank" rel="noreferrer">
              📁 Checklists folder
            </a>
          )}
          <button className="btn small ghost" onClick={() => void reload()}>
            ↻ Refresh
          </button>
          <button className="btn small" onClick={() => fileInput.current?.click()}>
            ⬆ Import
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            multiple
            hidden
            onChange={(e) => void importFiles(e.target.files)}
          />
          <a className="btn small primary" href={href({ name: 'checklist-edit', fileId: null })}>
            + New checklist
          </a>
        </div>
      </div>
      {importMessage && <div className={`callout ${importMessage.ok ? 'success' : 'danger'}`}>{importMessage.text}</div>}

      {loading || !files ? (
        <Loading label="Loading checklists…" />
      ) : files.length === 0 ? (
        <EmptyState title="No checklists yet" body="Create a checklist for your rebreather to get started.">
          <a className="btn primary" href={href({ name: 'checklist-edit', fileId: null })}>
            + New checklist
          </a>
        </EmptyState>
      ) : (
        <div className="stack-sm">
          {files.map((file) => {
            const c = file.checklist;
            return (
              <div key={file.id} className="card stack-sm">
                <div className="row spread nowrap-row">
                  <strong className="lg">{c?.name ?? file.fileName}</strong>
                  {c && <Toggle label={`Enable ${c.name}`} checked={enabled.has(c.id)} onChange={(on) => setEnabled(c.id, on)} />}
                </div>
                {c ? (
                  <>
                    {c.description && <span className="muted">{c.description}</span>}
                    <span className="subtle small">
                      {c.rebreather && `${c.rebreather} • `}
                      {c.items.length} checks • {c.version}
                      {c.author && ` • ${c.author}`}
                    </span>
                  </>
                ) : (
                  <span className="error small">⚠️ {file.error ?? 'Could not read this file.'}</span>
                )}
                <div className="row">
                  <span className="subtle tiny">
                    {file.fileName} · modified {formatDateTime(file.modifiedTime)}
                  </span>
                  <span className="spacer" />
                  {c && (
                    <a className="btn small" href={href({ name: 'checklist-edit', fileId: file.id })}>
                      ✎ Edit
                    </a>
                  )}
                  {!c && file.webViewLink && (
                    <a className="btn small" href={file.webViewLink} target="_blank" rel="noreferrer">
                      Open in Drive ↗
                    </a>
                  )}
                  <button className="btn small ghost danger" onClick={() => void remove(file.id, file.fileName, c?.id)}>
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
