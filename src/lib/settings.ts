import { DEFAULT_SETTINGS, type AppSettings } from './types';

/** Whether a checklist shows up when starting a session (all are, unless switched off). */
export function isChecklistEnabled(settings: AppSettings, id: string): boolean {
  return !settings.disabledChecklists.includes(id);
}

export function clampThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.cellDeviationThreshold;
  return Math.min(25, Math.max(1, value));
}

/**
 * Merges a (possibly hand-edited, partial) settings.json with the defaults.
 * `legacyEnabled`: an older file listed the enabled checklists instead of
 * the disabled ones; the caller turns that into `disabledChecklists`.
 */
export function parseSettings(json: string | null): { settings: AppSettings; error?: string; legacyEnabled?: string[] } {
  if (!json) return { settings: DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(json) as Partial<AppSettings> & { enabledChecklists?: unknown };
    const legacy =
      !Array.isArray(raw.disabledChecklists) && Array.isArray(raw.enabledChecklists) && raw.enabledChecklists.length > 0
        ? raw.enabledChecklists.map(String)
        : undefined;
    return {
      ...(legacy ? { legacyEnabled: legacy } : {}),
      settings: {
        disabledChecklists: Array.isArray(raw.disabledChecklists) ? raw.disabledChecklists.map(String) : [],
        cellDeviationThreshold:
          raw.cellDeviationThreshold === undefined
            ? DEFAULT_SETTINGS.cellDeviationThreshold
            : clampThreshold(Number(raw.cellDeviationThreshold)),
        theme: raw.theme === 'dark' ? 'dark' : 'light',
        diverName: typeof raw.diverName === 'string' ? raw.diverName : '',
      },
    };
  } catch (e) {
    return { settings: DEFAULT_SETTINGS, error: `settings.json could not be read: ${(e as Error).message}` };
  }
}

export function serializeSettings(settings: AppSettings): string {
  return JSON.stringify(settings, null, 2) + '\n';
}
