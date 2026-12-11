import { DEFAULT_SETTINGS, type AppSettings } from './types';

export function clampThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.cellDeviationThreshold;
  return Math.min(25, Math.max(1, value));
}

/** Merges a (possibly hand-edited, partial) settings.json with the defaults. */
export function parseSettings(json: string | null): { settings: AppSettings; error?: string } {
  if (!json) return { settings: DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(json) as Partial<AppSettings>;
    return {
      settings: {
        enabledChecklists: Array.isArray(raw.enabledChecklists) ? raw.enabledChecklists.map(String) : [],
        cellDeviationThreshold:
          raw.cellDeviationThreshold === undefined
            ? DEFAULT_SETTINGS.cellDeviationThreshold
            : clampThreshold(Number(raw.cellDeviationThreshold)),
        theme: raw.theme === 'light' ? 'light' : 'dark',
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
