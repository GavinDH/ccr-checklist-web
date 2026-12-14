import { isChecklistEnabled } from '../lib/settings';
import { useRef, useState } from 'react';
import { useApp } from '../AppContext';
import { FileWarning, FolderOpen, ListChecks, Pencil, Plus, RefreshCw, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { EmptyState, Loading, PageHeader, Toggle } from '../components/ui';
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
  const enabled = { has: (id: string) => isChecklistEnabled(settings, id) };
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
    const next = settings.disabledChecklists.filter((x) => x !== id);
    if (!on) next.push(id);
    void updateSettings({ disabledChecklists: next });
  };

  const remove = async (fileId: string, name: string, checklistId?: string) => {
    if (!confirm(`Move "${name}" to the Google Drive trash? Past sessions keep their own copy of the checklist.`)) return;
    try {
      await store.deleteChecklist(fileId);
      // Forget a deleted checklist's switch, so a new one with the same id starts enabled.
      if (checklistId && !enabled.has(checklistId)) setEnabled(checklistId, true);
      await reload();
    } catch (e) {
      reportError(e);
    }
  };

  const enabledCount = files?.filter((f) => f.checklist && enabled.has(f.checklist.id)).length ?? 0;

  return (
    <>
      <PageHeader
        title="Checklists"
        subtitle="Turn on the rebreather checklist you intend to use."
        actions={
          <>
            {folderUrl && (
              <a
                className="icon-btn surface"
                href={folderUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="Open checklists folder in Drive"
                title="Checklists folder"
              >
                <FolderOpen size={18} />
              </a>
            )}
            <button className="icon-btn surface" onClick={() => void reload()} aria-label="Refresh" title="Refresh">
              <RefreshCw size={18} />
            </button>
          </>
        }
      />

      <div className="stack">
        {message && (
          <div className="callout warning">
            <TriangleAlert size={18} /> {message}
          </div>
        )}

        <div className="grid-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <a className="btn primary" href={href({ name: 'checklist-edit', fileId: null })}>
            <Plus size={18} /> New
          </a>
          <button className="btn surface" onClick={() => fileInput.current?.click()}>
            <Upload size={18} /> Import JSON
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            multiple
            hidden
            onChange={(e) => void importFiles(e.target.files)}
          />
        </div>
        {importMessage && <div className={`callout ${importMessage.ok ? 'success' : 'danger'}`}>{importMessage.text}</div>}

        {loading || !files ? (
          <Loading label="Loading checklists…" />
        ) : files.length === 0 ? (
          <EmptyState icon={<ListChecks size={28} />} title="No checklists yet" body="Create a checklist for your rebreather to get started.">
            <a className="btn primary" href={href({ name: 'checklist-edit', fileId: null })}>
              <Plus size={18} /> New checklist
            </a>
          </EmptyState>
        ) : (
          <section>
            <h2 className="group-title">
              {files.length} available · {enabledCount} enabled
            </h2>
            <div className="stack-sm">
              {files.map((file) => {
                const c = file.checklist;
                const on = !!c && enabled.has(c.id);
                return (
                  <article key={file.id} className="card stack-sm" style={{ padding: 16 }}>
                    <div className="hstack nowrap" style={{ gap: 14, alignItems: 'flex-start' }}>
                      <span className={`row-icon ${c ? (on ? 'tone-accent' : 'tone-neutral') : 'tone-danger'}`}>
                        {c ? <ListChecks size={20} /> : <FileWarning size={20} />}
                      </span>
                      <div className="grow stack-xs">
                        <strong>{c?.name ?? file.fileName}</strong>
                        {c ? (
                          <span className="muted small">
                            {[c.rebreather, `${c.items.length} checks`, c.version && `v${c.version}`].filter(Boolean).join(' · ')}
                          </span>
                        ) : (
                          <span className="danger-text small">{file.error ?? 'Could not read this file.'}</span>
                        )}
                      </div>
                      {c && <Toggle label={`Enable ${c.name}`} checked={on} onChange={(v) => setEnabled(c.id, v)} />}
                    </div>
                    {c?.description && <p className="muted small">{c.description}</p>}
                    <div className="hstack" style={{ borderTop: '1px solid var(--hairline)', paddingTop: 10, marginTop: 2 }}>
                      <span className="subtle tiny grow ellipsis" title={file.fileName}>
                        {file.fileName} · {formatDateTime(file.modifiedTime)}
                      </span>
                      {c && (
                        <a className="btn sm ghost" href={href({ name: 'checklist-edit', fileId: file.id })}>
                          <Pencil size={15} /> Edit
                        </a>
                      )}
                      {!c && file.webViewLink && (
                        <a className="btn sm ghost" href={file.webViewLink} target="_blank" rel="noreferrer">
                          Open in Drive
                        </a>
                      )}
                      <button
                        className="icon-btn"
                        style={{ background: 'transparent', color: 'var(--danger-text)' }}
                        onClick={() => void remove(file.id, file.fileName, c?.id)}
                        aria-label={`Delete ${c?.name ?? file.fileName}`}
                        title="Delete"
                      >
                        <Trash2 size={17} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            <p className="group-footer">
              Checklists are JSON files in the <strong>Checklists</strong> folder of your Drive. The app can only see
              files it created, so add files from your computer with <em>Import JSON</em>.
            </p>
          </section>
        )}
      </div>
    </>
  );
}
