/** Runtime configuration, kept in the browser so one build can be hosted anywhere. */

const CLIENT_ID_KEY = 'ccr-google-client-id';
const FOLDER_KEY = 'ccr-root-folder';
const MODE_KEY = 'ccr-mode';

export const DEFAULT_ROOT_FOLDER = 'CCR Checklists';

/** Build-time client id (VITE_GOOGLE_CLIENT_ID) wins over the one typed in the app. */
export const BUILD_CLIENT_ID: string = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';

export function getClientId(): string {
  return BUILD_CLIENT_ID || localStorage.getItem(CLIENT_ID_KEY) || '';
}

export function setClientId(id: string) {
  localStorage.setItem(CLIENT_ID_KEY, id.trim());
}

export function getRootFolderName(): string {
  return localStorage.getItem(FOLDER_KEY) || DEFAULT_ROOT_FOLDER;
}

export function setRootFolderName(name: string) {
  localStorage.setItem(FOLDER_KEY, name.trim() || DEFAULT_ROOT_FOLDER);
}

export type Mode = 'drive' | 'demo';

export function getLastMode(): Mode | null {
  const m = localStorage.getItem(MODE_KEY);
  return m === 'drive' || m === 'demo' ? m : null;
}

export function setLastMode(mode: Mode | null) {
  if (mode) localStorage.setItem(MODE_KEY, mode);
  else localStorage.removeItem(MODE_KEY);
}
