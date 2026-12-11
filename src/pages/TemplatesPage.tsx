import { useApp } from '../AppContext';
import { Empty, Loading } from '../components/ui';
import { useLoad } from '../hooks';
import { formatDateTime } from '../lib/runFormat';
import { countItems } from '../lib/templateFormat';
import { href } from '../router';

const FORMAT_LABEL = { markdown: 'Markdown', json: 'JSON', gdoc: 'Google Doc' } as const;

export function TemplatesPage() {
  const { store, reportError } = useApp();
  const { data: templates, loading, reload } = useLoad(() => store.listTemplates(), [store]);
  const folderUrl = store.backend.folderUrl('templates');

  const remove = async (id: string, name: string) => {
    if (!confirm(`Move "${name}" to the Google Drive trash? Past runs keep their own copy of the checklist.`)) return;
    try {
      await store.deleteTemplate(id);
      await reload();
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="stack">
      <div className="section-head">
        <h1>Templates</h1>
        <div className="row">
          {folderUrl && (
            <a className="btn small ghost" href={folderUrl} target="_blank" rel="noreferrer">
              📁 Open Templates folder
            </a>
          )}
          <button className="btn small ghost" onClick={() => void reload()}>
            ↻ Refresh
          </button>
          <a className="btn small primary" href={href({ name: 'template-edit', id: null })}>
            + New template
          </a>
        </div>
      </div>
      <p className="muted">
        Every Markdown file (<code>.md</code>, <code>.txt</code>), JSON file or Google Doc in the <strong>Templates</strong>{' '}
        folder of your Drive becomes a checklist. Edit them here or directly in Drive and press Refresh.
      </p>

      {loading || !templates ? (
        <Loading />
      ) : templates.length === 0 ? (
        <Empty>No templates yet.</Empty>
      ) : (
        <div className="list">
          {templates.map((t) => (
            <div key={t.id} className="list-row static">
              <div>
                <strong>{t.template?.title ?? t.fileName}</strong>
                <div className="muted small">
                  {t.fileName} · {FORMAT_LABEL[t.format]} · {t.template ? `${countItems(t.template)} items` : '—'} ·
                  modified {formatDateTime(t.modifiedTime)}
                </div>
                {t.error && <div className="error small">⚠️ {t.error}</div>}
                {t.template && countItems(t.template) === 0 && (
                  <div className="error small">⚠️ No items found — use bullet points (“- item”) for checklist items.</div>
                )}
              </div>
              <div className="row">
                {t.format === 'gdoc' ? (
                  t.webViewLink && (
                    <a className="btn small" href={t.webViewLink} target="_blank" rel="noreferrer">
                      Edit in Google Docs ↗
                    </a>
                  )
                ) : (
                  <a className="btn small" href={href({ name: 'template-edit', id: t.id })}>
                    Edit
                  </a>
                )}
                <button className="btn small ghost danger" onClick={() => void remove(t.id, t.fileName)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
