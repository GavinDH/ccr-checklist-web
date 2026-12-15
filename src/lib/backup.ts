import type { BackupFile } from '../storage/LocalBackend';

/** A backup of everything the app stores: one readable JSON file. */
export interface Backup {
  app: 'ccr-checklist';
  version: 1;
  exportedAt: string;
  files: BackupFile[];
}

const FOLDERS = new Set(['root', 'checklists', 'sessions', 'setups', 'photos']);

export function makeBackup(files: BackupFile[], now = new Date()): Backup {
  return { app: 'ccr-checklist', version: 1, exportedAt: now.toISOString(), files };
}

export function backupFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `ccr-checklist-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Reads a backup file, or throws a readable error when it is not one. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a CCR Checklist backup (it is not JSON).');
  }
  const b = data as Partial<Backup>;
  if (!b || b.app !== 'ccr-checklist' || !Array.isArray(b.files)) {
    throw new Error('This file is not a CCR Checklist backup.');
  }
  if (b.version !== 1) throw new Error('This backup was made by a newer version of the app.');
  for (const f of b.files) {
    const ok =
      f &&
      typeof f.name === 'string' &&
      typeof f.mimeType === 'string' &&
      typeof f.modifiedTime === 'string' &&
      FOLDERS.has(f.folder) &&
      (typeof f.text === 'string' || typeof f.base64 === 'string');
    if (!ok) throw new Error('This backup is damaged: a file in it cannot be read.');
  }
  return b as Backup;
}
