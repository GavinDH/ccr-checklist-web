// ---------------------------------------------------------------------------
// Domain model
// ---------------------------------------------------------------------------

/** A checklist definition ("template"), authored by the user in Google Drive. */
export interface ChecklistTemplate {
  title: string;
  description: string;
  sections: TemplateSection[];
}

export interface TemplateSection {
  /** Stable id within the template (derived from position + title). */
  id: string;
  title: string;
  items: TemplateItem[];
}

export interface TemplateItem {
  id: string;
  text: string;
  /** Optional extra explanation shown under the item. */
  details: string;
  /** Required items must have a non-pending status before a run can be finished. */
  required: boolean;
}

/** Status id of a single checklist item. `pending` is built in; the rest come from settings. */
export type ItemStatusId = string;
export const PENDING: ItemStatusId = 'pending';

export interface ItemStatusDef {
  id: ItemStatusId;
  label: string;
  icon: string;
  color: string;
  /** ok = good outcome, problem = something went wrong, neutral = not applicable / skipped. */
  kind: 'ok' | 'problem' | 'neutral';
}

export type RunStatus = 'in_progress' | 'completed' | 'aborted';

/** A single execution of a checklist. Stored as one file in the Runs folder. */
export interface ChecklistRun {
  /** Format version of the stored data. */
  version: 1;
  /** Storage id (Drive file id). Empty until first saved. */
  id: string;
  title: string;
  status: RunStatus;
  templateId: string;
  templateName: string;
  /** Snapshot of the template at the moment the run was started. */
  template: ChecklistTemplate;
  operator: string;
  startedAt: string;
  finishedAt: string | null;
  updatedAt: string;
  notes: string;
  items: Record<string, RunItemState>;
}

export interface RunItemState {
  status: ItemStatusId;
  comment: string;
  updatedAt: string | null;
  updatedBy: string;
}

/** Lightweight info shown in run lists (read from file metadata, not content). */
export interface RunSummary {
  id: string;
  fileName: string;
  title: string;
  status: RunStatus;
  templateName: string;
  startedAt: string;
  finishedAt: string | null;
  operator: string;
  progress: string;
  webViewLink?: string;
}

export interface TemplateFile {
  id: string;
  fileName: string;
  /** 'markdown' (.md/.txt), 'json' or 'gdoc' (Google Doc, read-only in the app). */
  format: 'markdown' | 'json' | 'gdoc';
  modifiedTime: string;
  webViewLink?: string;
  template: ChecklistTemplate | null;
  error?: string;
}

/** Contents of settings.json in the root Drive folder. */
export interface AppSettings {
  appTitle: string;
  /** Default operator name for new runs; empty = use the Google account name. */
  defaultOperator: string;
  itemStatuses: ItemStatusDef[];
  /** Ask for confirmation when finishing a run that still has pending items. */
  confirmFinishWithPending: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  appTitle: 'CCR Checklists',
  defaultOperator: '',
  confirmFinishWithPending: true,
  itemStatuses: [
    { id: 'done', label: 'Done', icon: '✅', color: '#1a7f37', kind: 'ok' },
    { id: 'failed', label: 'Failed', icon: '❌', color: '#cf222e', kind: 'problem' },
    { id: 'skipped', label: 'Skipped', icon: '⏭️', color: '#9a6700', kind: 'neutral' },
    { id: 'na', label: 'N/A', icon: '➖', color: '#57606a', kind: 'neutral' },
  ],
};

export const PENDING_STATUS: ItemStatusDef = {
  id: PENDING,
  label: 'Pending',
  icon: '⬜',
  color: '#8c959f',
  kind: 'neutral',
};
