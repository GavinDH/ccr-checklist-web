import {
  PENDING,
  PENDING_STATUS,
  type AppSettings,
  type ChecklistRun,
  type ChecklistTemplate,
  type ItemStatusDef,
  type RunStatus,
  type RunSummary,
} from './types';

/*
 * A run is stored as ONE Markdown file. The top part is written for humans
 * (readable straight from Google Drive, even without this app). The app's own
 * data is kept in a fenced JSON block at the very end of the file.
 */

export const DATA_MARKER = '<!-- ccr-checklist-data: used by the app, please do not edit below this line -->';

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  in_progress: 'IN PROGRESS',
  completed: 'COMPLETED',
  aborted: 'ABORTED',
};

const RUN_STATUS_ICON: Record<RunStatus, string> = {
  in_progress: '🟡',
  completed: '✅',
  aborted: '⛔',
};

export function newRun(params: {
  template: ChecklistTemplate;
  templateId: string;
  templateName: string;
  operator: string;
  title?: string;
  now?: Date;
}): ChecklistRun {
  const now = (params.now ?? new Date()).toISOString();
  const items: ChecklistRun['items'] = {};
  for (const section of params.template.sections) {
    for (const item of section.items) {
      items[item.id] = { status: PENDING, comment: '', updatedAt: null, updatedBy: '' };
    }
  }
  return {
    version: 1,
    id: '',
    title: params.title?.trim() || params.template.title,
    status: 'in_progress',
    templateId: params.templateId,
    templateName: params.templateName,
    template: params.template,
    operator: params.operator,
    startedAt: now,
    finishedAt: null,
    updatedAt: now,
    notes: '',
    items,
  };
}

export function statusDef(settings: AppSettings, id: string): ItemStatusDef {
  if (id === PENDING) return PENDING_STATUS;
  return (
    settings.itemStatuses.find((s) => s.id === id) ?? {
      id,
      label: id,
      icon: '❔',
      color: '#57606a',
      kind: 'neutral',
    }
  );
}

export interface RunProgress {
  total: number;
  pending: number;
  ok: number;
  problem: number;
  neutral: number;
  requiredPending: number;
  counts: Record<string, number>;
}

export function runProgress(run: ChecklistRun, settings: AppSettings): RunProgress {
  const p: RunProgress = { total: 0, pending: 0, ok: 0, problem: 0, neutral: 0, requiredPending: 0, counts: {} };
  for (const section of run.template.sections) {
    for (const item of section.items) {
      const state = run.items[item.id];
      const status = state?.status ?? PENDING;
      p.total++;
      p.counts[status] = (p.counts[status] ?? 0) + 1;
      if (status === PENDING) {
        p.pending++;
        if (item.required) p.requiredPending++;
      } else {
        p[statusDef(settings, status).kind]++;
      }
    }
  }
  return p;
}

export function progressText(p: RunProgress): string {
  const done = p.total - p.pending;
  const parts = [`${done}/${p.total} checked`];
  if (p.problem) parts.push(`${p.problem} problem${p.problem === 1 ? '' : 's'}`);
  return parts.join(', ');
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local date/time as `YYYY-MM-DD HH:MM`. */
export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function safeFilePart(text: string): string {
  return text.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** e.g. `2026-12-11 1430 - Daily check - COMPLETED.md` (sorts chronologically). */
export function runFileName(run: ChecklistRun): string {
  const stamp = formatDateTime(run.startedAt).replace(':', '');
  return `${stamp} - ${safeFilePart(run.title) || 'Checklist'} - ${RUN_STATUS_LABEL[run.status]}.md`;
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function indent(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((l) => prefix + l)
    .join('\n');
}

export function serializeRun(run: ChecklistRun, settings: AppSettings): string {
  const p = runProgress(run, settings);
  const out: string[] = [];
  out.push(`# ${run.title}`, '');
  out.push('| Field | Value |', '| --- | --- |');
  out.push(`| Status | ${RUN_STATUS_ICON[run.status]} ${RUN_STATUS_LABEL[run.status]} |`);
  out.push(`| Checklist | ${escapeCell(run.templateName)} |`);
  out.push(`| Operator | ${escapeCell(run.operator || '—')} |`);
  out.push(`| Started | ${formatDateTime(run.startedAt)} |`);
  out.push(`| Finished | ${formatDateTime(run.finishedAt)} |`);
  out.push(`| Last updated | ${formatDateTime(run.updatedAt)} |`);
  const counts = [PENDING, ...settings.itemStatuses.map((s) => s.id)]
    .filter((id) => p.counts[id])
    .map((id) => {
      const def = statusDef(settings, id);
      return `${def.icon} ${def.label}: ${p.counts[id]}`;
    })
    .join(' · ');
  out.push(`| Progress | ${progressText(p)}${counts ? ` (${counts})` : ''} |`, '');

  if (run.notes.trim()) {
    out.push('## Notes', '', run.notes.trim(), '');
  }

  for (const section of run.template.sections) {
    out.push(`## ${section.title || 'Checklist'}`, '');
    for (const item of section.items) {
      const state = run.items[item.id];
      const def = statusDef(settings, state?.status ?? PENDING);
      const box = state && state.status !== PENDING ? '[x]' : '[ ]';
      const when = state?.updatedAt ? ` (${formatDateTime(state.updatedAt)}${state.updatedBy ? `, ${state.updatedBy}` : ''})` : '';
      out.push(`- ${box} ${def.icon} **${def.label.toUpperCase()}** — ${item.text}${item.required ? ' *(required)*' : ''}${when}`);
      if (state?.comment.trim()) out.push(indent(`> 💬 ${state.comment.trim()}`, '  '));
    }
    out.push('');
  }

  out.push('---', '', DATA_MARKER, '', '```json', JSON.stringify(run, null, 2), '```', '');
  return out.join('\n');
}

/** Reads the machine-readable block back. Throws if the file has no app data. */
export function parseRun(content: string, id: string): ChecklistRun {
  const markerAt = content.lastIndexOf(DATA_MARKER);
  const tail = markerAt >= 0 ? content.slice(markerAt) : content;
  const match = /```json\s*\n([\s\S]*?)\n```/.exec(tail);
  if (!match) throw new Error('This run file has no app data block (was it edited by hand?).');
  const run = JSON.parse(match[1]) as ChecklistRun;
  if (!run.template || !run.items) throw new Error('Run data is incomplete.');
  return { ...run, id };
}

export function cutBytes(text: string, maxBytes: number): string {
  const enc = new TextEncoder();
  if (enc.encode(text).length <= maxBytes) return text;
  let out = '';
  for (const ch of text) {
    if (enc.encode(out + ch).length > maxBytes) break;
    out += ch;
  }
  return out;
}

/** Metadata stored on the Drive file so run lists don't need to download every file. */
export function runMetadata(run: ChecklistRun, settings: AppSettings): Record<string, string> {
  const props: Record<string, string> = {
    ccrType: 'run',
    status: run.status,
    title: run.title,
    templateName: run.templateName,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? '',
    operator: run.operator,
    progress: progressText(runProgress(run, settings)),
  };
  // Drive limits each property to 124 bytes (key + value, UTF-8).
  for (const key of Object.keys(props)) props[key] = cutBytes(props[key], 120 - key.length);
  return props;
}

export function summaryFromMetadata(
  id: string,
  fileName: string,
  props: Record<string, string> | undefined,
  webViewLink?: string,
): RunSummary {
  // Fallback for files without metadata: derive what we can from the file name.
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2}) - (.*) - (IN PROGRESS|COMPLETED|ABORTED)\.md$/.exec(fileName);
  const statusFromName: RunStatus | undefined = m
    ? (Object.entries(RUN_STATUS_LABEL).find(([, v]) => v === m[5])?.[0] as RunStatus)
    : undefined;
  const status = (props?.status as RunStatus) || statusFromName || 'in_progress';
  return {
    id,
    fileName,
    webViewLink,
    title: props?.title || m?.[4] || fileName,
    status,
    templateName: props?.templateName || '',
    startedAt: props?.startedAt || (m ? new Date(`${m[1]}T${m[2]}:${m[3]}`).toISOString() : ''),
    finishedAt: props?.finishedAt || null,
    operator: props?.operator || '',
    progress: props?.progress || '',
  };
}

export function summaryFromRun(run: ChecklistRun, settings: AppSettings): RunSummary {
  return summaryFromMetadata(run.id, runFileName(run), runMetadata(run, settings));
}
