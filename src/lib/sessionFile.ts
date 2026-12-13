import { cellIds, linearityVerdict, parseCellCalibrationValue, type CellCalibrationValue } from './cellCalibration';
import { completionFor, formatDuration, linkedCalibrationValue, photoPairSeconds, photosFor, progressText } from './sessions';
import type { ChecklistItemDefinition, ChecklistSession, ChecklistSessionStatus, PhotoRef, SessionSummary } from './types';

/*
 * A session is stored as ONE Markdown file in the Sessions folder. The top is
 * written for people (readable directly in Google Drive, without the app); the
 * app's own data lives in a fenced JSON block at the end.
 */

export const DATA_MARKER = '<!-- ccr-checklist-data: used by the app, please do not edit below this line -->';

export const STATUS_LABEL: Record<ChecklistSessionStatus, string> = {
  ongoing: 'ONGOING',
  completed: 'COMPLETED',
  abandoned: 'ABANDONED',
};

const STATUS_ICON: Record<ChecklistSessionStatus, string> = {
  ongoing: '🟡',
  completed: '✅',
  abandoned: '⛔',
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local date/time as `YYYY-MM-DD HH:MM` (with `:SS` when `seconds`). */
export function formatDateTime(iso: string | null | undefined, seconds = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return seconds ? `${base}:${pad(d.getSeconds())}` : base;
}

function safeFilePart(text: string): string {
  return text.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** e.g. `2026-12-11 1430 - Kiss Sidewinder Protec - COMPLETED.md` — sorts chronologically. */
export function sessionFileName(session: ChecklistSession): string {
  const stamp = formatDateTime(session.startedAt).replace(':', '');
  return `${stamp} - ${safeFilePart(session.checklistName) || 'Checklist'} - ${STATUS_LABEL[session.status]}.md`;
}

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

const mv = (n: number | null) => (n === null ? '–' : n.toFixed(2));

function calibrationTable(value: CellCalibrationValue, cellCount: number): string[] {
  const phases = (['air', 'oxygen'] as const).filter((p) => value[p]);
  const out = ['| Cell | ' + phases.map((p) => (p === 'air' ? 'Air (mV)' : 'Oxygen (mV)')).join(' | ') + ' |'];
  out.push('| --- |' + phases.map(() => ' ---: |').join(''));
  for (const id of cellIds(cellCount)) {
    out.push(`| ${id.toUpperCase()} | ` + phases.map((p) => cell(value[p]?.[id] || '–')).join(' | ') + ' |');
  }
  return out;
}

function itemBlock(session: ChecklistSession, item: ChecklistItemDefinition, index: number): string[] {
  const completion = completionFor(session, item.id);
  const out: string[] = [];
  const box = completion ? '[x] ✅' : '[ ] ⬜';
  const crit = item.criticality === 'critical' ? ' *(critical)*' : '';
  out.push(`### ${index + 1}. ${box} ${item.title}${crit}`, '');
  if (item.detail) out.push(item.detail, '');
  if (item.expectedAction) out.push(`**Expected action:** ${item.expectedAction}`, '');
  out.push(completion ? `**Confirmed:** ${formatDateTime(completion.completedAt, true)}` : '**Not confirmed**', '');

  if (item.cellCalibration?.enabled) {
    const value = parseCellCalibrationValue(completion?.value ?? null);
    if (value) out.push(...calibrationTable(value, item.cellCalibration.cellCount), '');
  } else if (item.linearityCheck?.enabled) {
    const { verdict, results } = linearityVerdict(
      linkedCalibrationValue(session, item),
      item.linearityCheck.cellCount,
      session.cellDeviationThreshold,
    );
    const verdictText =
      verdict === 'approved'
        ? '✅ Approved: cells are within threshold'
        : verdict === 'warning'
          ? '⚠️ Warning: review cell deviation'
          : 'Incomplete: air and oxygen millivolts missing';
    out.push(`**Linearity (±${session.cellDeviationThreshold}%):** ${verdictText}`, '');
    out.push('| Cell | Air mV | Air ÷ 0.21 | Oxygen mV | % |', '| --- | ---: | ---: | ---: | ---: |');
    for (const r of results) {
      const pct = r.percentage === null ? '–' : `${r.percentage.toFixed(1)}%${r.state === 'warning' ? ' ⚠️' : ''}`;
      out.push(`| ${r.cellId.toUpperCase()} | ${mv(r.airVoltage)} | ${mv(r.theoreticalValue)} | ${mv(r.oxygenVoltage)} | ${pct} |`);
    }
    out.push('');
  } else if (completion?.value) {
    const label = item.input?.label ?? 'Value';
    out.push(`**${label}:** ${completion.value}${item.input?.unit ? ` ${item.input.unit}` : ''}`, '');
  }
  if (completion?.notes) out.push(`> 📝 ${completion.notes.replace(/\n/g, '\n> ')}`, '');
  const photos = photosFor(session, item.id);
  if (photos.length) {
    out.push('**Photos** (in the Photos folder):', '');
    for (const p of photos) out.push(`- ${photoLine(p)}`);
    const gap = photoPairSeconds(photos);
    if (gap !== null) out.push(`- Time between before and after: ${formatDuration(gap)}`);
    out.push('');
  }
  return out;
}

const ROLE_TEXT: Record<PhotoRef['role'], string> = { screen: 'Computer screen', before: 'Before', after: 'After' };

function photoLine(p: PhotoRef): string {
  const what = `📷 ${ROLE_TEXT[p.role]}${p.phase ? ` (${p.phase === 'air' ? 'air' : 'oxygen'} mV)` : ''}`;
  const name = p.webViewLink ? `[${p.fileName}](${p.webViewLink})` : `\`${p.fileName}\``;
  const read = p.readValues?.length ? `, numbers read by the app: ${p.readValues.join(' · ')}` : '';
  return `${what}, ${formatDateTime(p.takenAt, true)}: ${name}${read}`;
}

/** e.g. `2026-12-11 1430 - Kiss Sidewinder Protec - 6 Negative check - before 143512.jpg`. */
export function photoFileName(session: ChecklistSession, item: ChecklistItemDefinition, role: PhotoRef['role'], takenAt: Date): string {
  const stamp = formatDateTime(session.startedAt).replace(':', '');
  const index = session.checklist.items.findIndex((i) => i.id === item.id) + 1;
  const time = `${pad(takenAt.getHours())}${pad(takenAt.getMinutes())}${pad(takenAt.getSeconds())}`;
  const what = role === 'screen' ? 'screen' : role;
  return `${stamp} - ${safeFilePart(session.checklistName)} - ${index} ${safeFilePart(item.title).slice(0, 40)} - ${what} ${time}.jpg`;
}

export function serializeSession(session: ChecklistSession): string {
  const out: string[] = [];
  out.push(`# ${session.checklistName}`, '');
  out.push('| Field | Value |', '| --- | --- |');
  out.push(`| Status | ${STATUS_ICON[session.status]} ${STATUS_LABEL[session.status]} |`);
  out.push(`| Rebreather | ${cell(session.rebreather || '—')} |`);
  out.push(`| Checklist | ${cell(session.checklistName)} (version ${cell(session.checklist.version)}) |`);
  out.push(`| Mode | ${session.mode === 'guided' ? 'Guided (one step at a time)' : 'Regular (any order)'} |`);
  out.push(`| Diver | ${cell(session.diver || '—')} |`);
  out.push(`| Started | ${formatDateTime(session.startedAt, true)} |`);
  out.push(`| Completed | ${formatDateTime(session.completedAt, true)} |`);
  out.push(`| Last updated | ${formatDateTime(session.updatedAt, true)} |`);
  out.push(`| Progress | ${progressText(session)} |`, '');
  out.push('## Checks', '');
  session.checklist.items.forEach((item, index) => out.push(...itemBlock(session, item, index)));
  out.push('---', '', DATA_MARKER, '', '```json', JSON.stringify(session, null, 2), '```', '');
  return out.join('\n');
}

/** Reads the machine-readable block back. Throws if the file has no app data. */
export function parseSession(content: string, id: string): ChecklistSession {
  const markerAt = content.lastIndexOf(DATA_MARKER);
  const tail = markerAt >= 0 ? content.slice(markerAt) : content;
  const match = /```json\s*\n([\s\S]*?)\n```/.exec(tail);
  if (!match) throw new Error('This session file has no app data block (was it edited by hand?).');
  const session = JSON.parse(match[1]) as ChecklistSession;
  if (!session.checklist?.items || !Array.isArray(session.completions)) throw new Error('Session data is incomplete.');
  return { ...session, id };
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

/** Drive appProperties so history lists don't need to download every file. */
export function sessionMetadata(session: ChecklistSession): Record<string, string> {
  const props: Record<string, string> = {
    ccrType: 'session',
    status: session.status,
    mode: session.mode,
    checklistName: session.checklistName,
    rebreather: session.rebreather,
    diver: session.diver,
    startedAt: session.startedAt,
    completedAt: session.completedAt ?? '',
    progress: progressText(session),
  };
  // Drive limits each property to 124 bytes (key + value, UTF-8).
  for (const key of Object.keys(props)) props[key] = cutBytes(props[key], 120 - key.length);
  return props;
}

const FILE_NAME = /^(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2}) - (.*) - (ONGOING|COMPLETED|ABANDONED)\.md$/;

export function summaryFromMetadata(
  id: string,
  fileName: string,
  props: Record<string, string> | undefined,
): SessionSummary {
  // Fallback for files without metadata: derive what we can from the file name.
  const m = FILE_NAME.exec(fileName);
  const statusFromName = m
    ? (Object.entries(STATUS_LABEL).find(([, v]) => v === m[5])?.[0] as ChecklistSessionStatus)
    : undefined;
  return {
    id,
    fileName,
    checklistName: props?.checklistName || m?.[4] || fileName,
    rebreather: props?.rebreather || '',
    status: (props?.status as ChecklistSessionStatus) || statusFromName || 'ongoing',
    mode: (props?.mode as SessionSummary['mode']) || '',
    diver: props?.diver || '',
    startedAt: props?.startedAt || (m ? new Date(`${m[1]}T${m[2]}:${m[3]}`).toISOString() : ''),
    completedAt: props?.completedAt || null,
    progress: props?.progress || '',
  };
}
