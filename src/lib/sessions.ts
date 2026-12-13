import { parseCellCalibrationValue, type CellCalibrationValue } from './cellCalibration';
import type {
  ChecklistDefinition,
  ChecklistItemCompletion,
  ChecklistItemDefinition,
  ChecklistMode,
  ChecklistSession,
  PhotoRef,
} from './types';

export function newSession(params: {
  checklist: ChecklistDefinition;
  mode: ChecklistMode;
  diver: string;
  cellDeviationThreshold: number;
  now?: Date;
}): ChecklistSession {
  const now = (params.now ?? new Date()).toISOString();
  return {
    format: 1,
    id: '',
    checklistId: params.checklist.id,
    checklistName: params.checklist.name,
    rebreather: params.checklist.rebreather,
    checklist: params.checklist,
    mode: params.mode,
    status: 'ongoing',
    diver: params.diver,
    startedAt: now,
    completedAt: null,
    updatedAt: now,
    cellDeviationThreshold: params.cellDeviationThreshold,
    completions: [],
  };
}

export function completionFor(session: ChecklistSession, itemId: string): ChecklistItemCompletion | undefined {
  return session.completions.find((c) => c.itemId === itemId);
}

/** The first item that has not been confirmed yet (the active step in guided mode). */
export function currentItem(session: ChecklistSession): ChecklistItemDefinition | null {
  return session.checklist.items.find((item) => !completionFor(session, item.id)) ?? null;
}

export function sessionProgress(session: ChecklistSession) {
  const total = session.checklist.items.length;
  const completed = session.checklist.items.filter((item) => completionFor(session, item.id)).length;
  return { completed, total, percentage: total === 0 ? 0 : Math.round((completed / total) * 100) };
}

export function progressText(session: ChecklistSession): string {
  const { completed, total } = sessionProgress(session);
  return `${completed}/${total} checks`;
}

/**
 * Confirms an item. When every item is confirmed the session is completed
 * automatically — the same behaviour as the native app.
 */
export function completeItem(
  session: ChecklistSession,
  itemId: string,
  value: string | null,
  notes: string | null,
  now = new Date(),
): ChecklistSession {
  if (session.status !== 'ongoing') throw new Error('This session is no longer ongoing.');
  const at = now.toISOString();
  const completion: ChecklistItemCompletion = { itemId, completedAt: at, value, notes: notes?.trim() || null };
  const completions = [...session.completions.filter((c) => c.itemId !== itemId), completion];
  const next: ChecklistSession = { ...session, completions, updatedAt: at };
  const allDone = next.checklist.items.every((item) => completions.some((c) => c.itemId === item.id));
  return allDone ? { ...next, status: 'completed', completedAt: at } : next;
}

/** Native behaviour: a completed session cannot be abandoned. */
export function abandonSession(session: ChecklistSession, now = new Date()): ChecklistSession {
  if (session.status === 'completed') return session;
  return { ...session, status: 'abandoned', updatedAt: now.toISOString() };
}

/**
 * Merges the cell millivolts recorded by the *other* calibration items in the
 * same group (e.g. the air step and the oxygen step) — ported from the native
 * session screen.
 */
export function linkedCalibrationValue(session: ChecklistSession, item: ChecklistItemDefinition): CellCalibrationValue | null {
  const groupId = item.cellCalibration?.groupId ?? item.linearityCheck?.groupId;
  if (!groupId) return null;
  const linked = session.checklist.items.filter(
    (candidate) =>
      candidate.id !== item.id && candidate.cellCalibration?.enabled && candidate.cellCalibration.groupId === groupId,
  );
  return linked.reduce<CellCalibrationValue | null>((merged, linkedItem) => {
    const parsed = parseCellCalibrationValue(completionFor(session, linkedItem.id)?.value ?? null);
    return parsed ? { ...(merged ?? {}), ...parsed } : merged;
  }, null);
}

// ----- photos -----------------------------------------------------------------

export function photosFor(session: ChecklistSession, itemId: string): PhotoRef[] {
  return session.photos?.[itemId] ?? [];
}

export function addPhoto(session: ChecklistSession, itemId: string, photo: PhotoRef): ChecklistSession {
  if (session.status !== 'ongoing') throw new Error('Photos can only be added while the session is ongoing.');
  return {
    ...session,
    updatedAt: new Date().toISOString(),
    photos: { ...session.photos, [itemId]: [...photosFor(session, itemId), photo] },
  };
}

export function removePhoto(session: ChecklistSession, itemId: string, fileId: string): ChecklistSession {
  const remaining = photosFor(session, itemId).filter((p) => p.fileId !== fileId);
  const photos = { ...session.photos, [itemId]: remaining };
  if (remaining.length === 0) delete photos[itemId];
  return { ...session, updatedAt: new Date().toISOString(), photos };
}

/** Seconds between the first "before" and the last "after" photo of a photo pair. */
export function photoPairSeconds(photos: PhotoRef[]): number | null {
  const before = photos.find((p) => p.role === 'before');
  const after = [...photos].reverse().find((p) => p.role === 'after');
  if (!before || !after) return null;
  return Math.round((new Date(after.takenAt).getTime() - new Date(before.takenAt).getTime()) / 1000);
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
}
