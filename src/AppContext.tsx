import { createContext, useContext } from 'react';
import type { AppSettings } from './lib/types';
import type { ChecklistStore } from './storage/ChecklistStore';

export interface AppContextValue {
  store: ChecklistStore;
  settings: AppSettings;
  settingsError?: string;
  userName: string;
  setSettings(settings: AppSettings): void;
  /** Report an error from any page; handles expired sessions centrally. */
  reportError(error: unknown): void;
  disconnect(): void;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppContext');
  return ctx;
}
