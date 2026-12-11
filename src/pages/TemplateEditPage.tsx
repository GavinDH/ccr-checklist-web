import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../AppContext';
import { Loading } from '../components/ui';
import { countItems, parseJsonTemplate, parseMarkdownTemplate, stripExtension } from '../lib/templateFormat';
import type { ChecklistTemplate } from '../lib/types';
import { href, navigate } from '../router';

const NEW_TEMPLATE = `# New checklist
Short description of when to use this checklist.

## First section
- First item
- Second item (required)
  Extra explanation for the second item.

## Second section
- Another item
`;

export function TemplateEditPage({ id }: { id: string | null }) {
  const { store, reportError } = useApp();
  const [fileName, setFileName] = useState(id ? '' : 'New checklist.md');
  const [source, setSource] = useState(id ? '' : NEW_TEMPLATE);
  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      try {
        const templates = await store.listTemplates();
        const file = templates.find((t) => t.id === id);
        if (!file) throw new Error('Template not found. It may have been moved or deleted in Drive.');
        const text = await store.readTemplateSource(id, file.format);
        if (!cancelled) {
          setFileName(file.fileName);
          setSource(text);
        }
      } catch (e) {
        reportError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, store, reportError]);

  const isJson = /\.json$/i.test(fileName);
  const preview = useMemo((): { template: ChecklistTemplate | null; error?: string } => {
    try {
      const fallback = stripExtension(fileName) || 'Untitled';
      return { template: isJson ? parseJsonTemplate(source, fallback) : parseMarkdownTemplate(source, fallback) };
    } catch (e) {
      return { template: null, error: (e as Error).message };
    }
  }, [source, fileName, isJson]);

  const save = async () => {
    let name = fileName.trim();
    if (!name) return alert('Please enter a file name.');
    if (!/\.(md|markdown|txt|json)$/i.test(name)) name += '.md';
    setSaving(true);
    try {
      const savedId = await store.saveTemplate(id, name, source);
      setDirty(false);
      if (!id) navigate({ name: 'template-edit', id: savedId });
      else setFileName(name);
    } catch (e) {
      reportError(e);
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loading label="Loading template…" />;

  return (
    <div className="stack">
      <div className="section-head">
        <h1>{id ? 'Edit template' : 'New template'}</h1>
        <div className="row">
          <a className="btn small ghost" href={href({ name: 'templates' })}>
            ← Templates
          </a>
          <button className="btn small primary" disabled={saving || !preview.template} onClick={() => void save()}>
            {saving ? 'Saving…' : dirty || !id ? 'Save to Drive' : 'Saved ✓'}
          </button>
        </div>
      </div>
      <label className="field">
        <span>File name (in the Templates folder)</span>
        <input
          value={fileName}
          onChange={(e) => {
            setFileName(e.target.value);
            setDirty(true);
          }}
        />
      </label>
      <div className="editor">
        <div className="editor-pane">
          <textarea
            className="source"
            value={source}
            spellCheck={false}
            onChange={(e) => {
              setSource(e.target.value);
              setDirty(true);
            }}
          />
          <details className="muted small help">
            <summary>Format help</summary>
            <p>
              <code># Title</code> — checklist name · <code>## Section</code> — starts a section · <code>- item</code> —
              a checklist item · add <code>(required)</code> to make an item mandatory · indent lines under an item for
              extra help text.
            </p>
          </details>
        </div>
        <div className="editor-pane preview card">
          <div className="muted tiny">PREVIEW</div>
          {preview.error && <p className="error">⚠️ {preview.error}</p>}
          {preview.template && (
            <>
              <h2>{preview.template.title}</h2>
              {preview.template.description && <p className="muted">{preview.template.description}</p>}
              {preview.template.sections.map((s) => (
                <div key={s.id}>
                  {s.title && <h3>{s.title}</h3>}
                  <ul className="preview-items">
                    {s.items.map((it) => (
                      <li key={it.id}>
                        ⬜ {it.text} {it.required && <span className="tag">required</span>}
                        {it.details && <div className="muted small details">{it.details}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <p className="muted small">{countItems(preview.template)} items</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
