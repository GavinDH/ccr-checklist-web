import { DEFAULT_SETTINGS, PENDING, type AppSettings, type ItemStatusDef } from './types';

/** Merges a (possibly hand-edited, partial) settings.json with the defaults. */
export function parseSettings(json: string | null): { settings: AppSettings; error?: string } {
  if (!json) return { settings: DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(json) as Partial<AppSettings>;
    const statuses = Array.isArray(raw.itemStatuses)
      ? raw.itemStatuses
          .filter((s): s is ItemStatusDef => !!s && typeof s.id === 'string' && s.id !== PENDING)
          .map((s): ItemStatusDef => ({
            id: s.id,
            label: s.label || s.id,
            icon: s.icon || '•',
            color: s.color || '#57606a',
            kind: s.kind === 'ok' || s.kind === 'problem' ? s.kind : 'neutral',
          }))
      : [];
    return {
      settings: {
        appTitle: typeof raw.appTitle === 'string' && raw.appTitle ? raw.appTitle : DEFAULT_SETTINGS.appTitle,
        defaultOperator: typeof raw.defaultOperator === 'string' ? raw.defaultOperator : '',
        confirmFinishWithPending: raw.confirmFinishWithPending ?? DEFAULT_SETTINGS.confirmFinishWithPending,
        itemStatuses: statuses.length ? statuses : DEFAULT_SETTINGS.itemStatuses,
      },
    };
  } catch (e) {
    return { settings: DEFAULT_SETTINGS, error: `settings.json could not be read: ${(e as Error).message}` };
  }
}

export function serializeSettings(settings: AppSettings): string {
  return JSON.stringify(settings, null, 2) + '\n';
}
