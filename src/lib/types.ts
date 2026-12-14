// ---------------------------------------------------------------------------
// Domain model — mirrors the CCR Checklist native app
// (src/features/checklists/types.ts and src/features/sessions/types.ts).
// ---------------------------------------------------------------------------

export type ChecklistMode = 'guided' | 'regular';

export type ChecklistItemInputType = 'none' | 'number' | 'text' | 'choice';

export type ChecklistValidationRule = {
  type: 'min' | 'max' | 'range' | 'regex' | 'required';
  value?: number | string;
  min?: number;
  max?: number;
  message: string;
};

export type ChecklistItemInput = {
  type: ChecklistItemInputType;
  label?: string;
  unit?: string;
  placeholder?: string;
  required?: boolean;
  /** Options for `choice` inputs. */
  options?: string[];
  validationRules?: ChecklistValidationRule[];
};

export type CellCount = 3 | 4 | 5;

export type CellCalibrationConfig = {
  enabled: boolean;
  cellCount: CellCount;
  groupId: string;
  phase: 'air' | 'oxygen' | 'both';
};

export type CellLinearityCheckConfig = {
  enabled: boolean;
  cellCount: CellCount;
  groupId: string;
};

/**
 * Optional before/after photos, e.g. of the computer during a negative or
 * positive pressure check: a first photo, then a second one after `waitMinutes`.
 */
export type PhotoPairConfig = {
  enabled: boolean;
  waitMinutes: number;
};

export type ChecklistItemDefinition = {
  id: string;
  title: string;
  detail: string;
  criticality: 'standard' | 'critical';
  expectedAction?: string;
  input?: ChecklistItemInput;
  cellCalibration?: CellCalibrationConfig;
  linearityCheck?: CellLinearityCheckConfig;
  photoPair?: PhotoPairConfig;
  notesEnabled?: boolean;
};

export type ChecklistDefinition = {
  id: string;
  name: string;
  rebreather: string;
  version: string;
  description: string;
  author: string;
  updatedAt: string;
  items: ChecklistItemDefinition[];
};

export type ChecklistSessionStatus = 'completed' | 'ongoing' | 'abandoned';

export type ChecklistItemCompletion = {
  itemId: string;
  completedAt: string;
  /** Captured value: plain text/number, or JSON for cell calibration (`{"air":{"c1":"10.1",…}}`). */
  value: string | null;
  notes: string | null;
};

/** A photo stored in the Photos folder in Drive, linked to one checklist item. */
export type PhotoRef = {
  fileId: string;
  fileName: string;
  takenAt: string;
  /** screen = photo of the computer for reading millivolts; before/after = photo pair. */
  role: 'screen' | 'before' | 'after';
  /** For millivolt photos: which calibration phase it was used for. */
  phase?: 'air' | 'oxygen';
  /** Numbers the app read from the photo (for reference only; the confirmed values are in the completion). */
  readValues?: string[];
  webViewLink?: string;
};

/** One execution of a checklist. Stored as one Markdown file in the Sessions folder. */
export type ChecklistSession = {
  /** Data format version. */
  format: 1;
  /** Storage id (Drive file id). Empty until first saved. */
  id: string;
  checklistId: string;
  checklistName: string;
  rebreather: string;
  /** Snapshot of the checklist definition when the session was started. */
  checklist: ChecklistDefinition;
  mode: ChecklistMode;
  status: ChecklistSessionStatus;
  diver: string;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
  /** Cell deviation threshold (%) used for the linearity check in this session. */
  cellDeviationThreshold: number;
  completions: ChecklistItemCompletion[];
  /** Optional photos per checklist item id. */
  photos?: Record<string, PhotoRef[]>;
};

/** Lightweight info for history lists, read from Drive file metadata only. */
export type SessionSummary = {
  id: string;
  fileName: string;
  checklistName: string;
  rebreather: string;
  status: ChecklistSessionStatus;
  mode: ChecklistMode | '';
  diver: string;
  startedAt: string;
  completedAt: string | null;
  progress: string;
};

export type ChecklistFile = {
  id: string;
  fileName: string;
  modifiedTime: string;
  webViewLink?: string;
  checklist: ChecklistDefinition | null;
  error?: string;
};

export type ThemePreference = 'dark' | 'light';

/** Contents of settings.json in the root Drive folder. */
export type AppSettings = {
  /**
   * Ids of the checklists ("rebreathers") the user switched off. Every other
   * checklist is enabled, so new and imported checklists are on by default.
   */
  disabledChecklists: string[];
  /** Linearity warning threshold in percent (1–25, default 5). */
  cellDeviationThreshold: number;
  theme: ThemePreference;
  /** Name recorded on sessions; empty = Google account name. */
  diverName: string;
};

export const DEFAULT_CELL_THRESHOLD = 5;

export const DEFAULT_SETTINGS: AppSettings = {
  disabledChecklists: [],
  cellDeviationThreshold: DEFAULT_CELL_THRESHOLD,
  theme: 'light',
  diverName: '',
};
