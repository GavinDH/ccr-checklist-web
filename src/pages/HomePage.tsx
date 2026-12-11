import { useState } from 'react';
import { useApp } from '../AppContext';
import { Empty, Loading, RunStatusBadge } from '../components/ui';
import { useLoad } from '../hooks';
import { formatDateTime, newRun } from '../lib/runFormat';
import { countItems } from '../lib/templateFormat';
import type { TemplateFile } from '../lib/types';
import { href, navigate } from '../router';

export function HomePage() {
  const { store, settings, userName, reportError } = useApp();
  const { data, loading } = useLoad(() => Promise.all([store.listTemplates(), store.listRuns()]), [store]);
  const [starting, setStarting] = useState<TemplateFile | null>(null);

  if (loading || !data) return <Loading />;
  const [templates, runs] = data;
  const inProgress = runs.filter((r) => r.status === 'in_progress');
  const recent = runs.filter((r) => r.status !== 'in_progress').slice(0, 5);

  return (
    <div className="stack">
      {inProgress.length > 0 && (
        <section>
          <h2>In progress</h2>
          <div className="list">
            {inProgress.map((r) => (
              <a key={r.id} className="list-row" href={href({ name: 'run', id: r.id })}>
                <div>
                  <strong>{r.title}</strong>
                  <div className="muted small">
                    Started {formatDateTime(r.startedAt)}
                    {r.operator && ` by ${r.operator}`} · {r.progress}
                  </div>
                </div>
                <span className="btn small">Continue →</span>
              </a>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>Start a checklist</h2>
          <a className="btn small ghost" href={href({ name: 'template-edit', id: null })}>
            + New template
          </a>
        </div>
        {templates.length === 0 ? (
          <Empty>
            No checklist templates yet. <a href={href({ name: 'template-edit', id: null })}>Create one</a> or add a
            Markdown file / Google Doc to the <strong>Templates</strong> folder in Drive.
          </Empty>
        ) : (
          <div className="grid">
            {templates.map((t) => (
              <button
                key={t.id}
                className="card template-card"
                disabled={!t.template || countItems(t.template) === 0}
                onClick={() => setStarting(t)}
              >
                <strong>{t.template?.title ?? t.fileName}</strong>
                {t.template?.description && <span className="muted small clamp">{t.template.description}</span>}
                <span className="muted small">
                  {t.template
                    ? `${countItems(t.template)} items · ${t.template.sections.filter((s) => s.title).length || 1} section(s)`
                    : `⚠️ ${t.error ?? 'Could not read file'}`}
                  {t.format === 'gdoc' && ' · Google Doc'}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>Recently finished</h2>
          <a className="btn small ghost" href={href({ name: 'history' })}>
            All history →
          </a>
        </div>
        {recent.length === 0 ? (
          <Empty>Finished checklists will appear here.</Empty>
        ) : (
          <div className="list">
            {recent.map((r) => (
              <a key={r.id} className="list-row" href={href({ name: 'run', id: r.id })}>
                <div>
                  <strong>{r.title}</strong>
                  <div className="muted small">
                    {formatDateTime(r.finishedAt || r.startedAt)}
                    {r.operator && ` · ${r.operator}`} · {r.progress}
                  </div>
                </div>
                <RunStatusBadge status={r.status} />
              </a>
            ))}
          </div>
        )}
      </section>

      {starting?.template && (
        <StartDialog
          file={starting}
          defaultOperator={settings.defaultOperator || userName}
          onCancel={() => setStarting(null)}
          onStart={async (title, operator) => {
            try {
              const run = newRun({
                template: starting.template!,
                templateId: starting.id,
                templateName: starting.fileName,
                operator,
                title,
              });
              const saved = await store.saveRun(run, settings);
              navigate({ name: 'run', id: saved.id });
            } catch (e) {
              reportError(e);
              setStarting(null);
            }
          }}
        />
      )}
    </div>
  );
}

function StartDialog(props: {
  file: TemplateFile;
  defaultOperator: string;
  onCancel(): void;
  onStart(title: string, operator: string): Promise<void>;
}) {
  const template = props.file.template!;
  const [title, setTitle] = useState(template.title);
  const [operator, setOperator] = useState(props.defaultOperator);
  const [busy, setBusy] = useState(false);

  return (
    <div className="modal-backdrop" onClick={props.onCancel}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await props.onStart(title, operator);
          setBusy(false);
        }}
      >
        <h2>Start “{template.title}”</h2>
        {template.description && <p className="muted">{template.description}</p>}
        <label className="field">
          <span>Name for this run</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          <small className="muted">Used in the file name in Drive, e.g. add a location or serial number.</small>
        </label>
        <label className="field">
          <span>Operator</span>
          <input value={operator} onChange={(e) => setOperator(e.target.value)} />
        </label>
        <div className="row end">
          <button type="button" className="btn ghost" onClick={props.onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Creating…' : 'Start checklist'}
          </button>
        </div>
      </form>
    </div>
  );
}
