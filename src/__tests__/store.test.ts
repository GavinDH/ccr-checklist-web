import { isChecklistEnabled } from '../lib/settings';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CHECKLISTS } from '../lib/checklists';
import { completeItem, newSession } from '../lib/sessions';
import { DEFAULT_SETTINGS } from '../lib/types';
import { ChecklistStore } from '../storage/ChecklistStore';
import { MemoryBackend } from '../storage/MemoryBackend';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe('ChecklistStore', () => {
  it('bootstraps the folder and records a session end to end', async () => {
    const backend = new MemoryBackend(memoryStorage());
    const store = new ChecklistStore(backend);
    await store.init();

    expect((await backend.listFiles('root')).map((f) => f.name).sort()).toEqual(['settings.json']);
    expect((await store.loadSettings()).settings).toEqual(DEFAULT_SETTINGS);

    const [file] = await store.listChecklists();
    expect(file.fileName).toBe('kiss-sidewinder-pre-dive.json');
    expect(file.checklist).toEqual(DEFAULT_CHECKLISTS[0]);

    let session = await store.saveSession(
      newSession({ checklist: file.checklist!, mode: 'regular', diver: 'Sam', cellDeviationThreshold: 5 }),
    );
    expect(session.id).toBeTruthy();
    expect((await store.listSessions())[0]).toMatchObject({ status: 'ongoing', diver: 'Sam' });

    for (const item of file.checklist!.items) session = completeItem(session, item.id, null, null);
    await store.saveSession(session);
    const [summary] = await store.listSessions();
    expect(summary.status).toBe('completed');
    expect(summary.fileName).toMatch(/COMPLETED\.md$/);
    expect((await store.loadSession(session.id)).completions).toHaveLength(12);

    expect(await store.deleteAllSessions()).toBe(1);
    expect(await store.listSessions()).toHaveLength(0);
  });

  it('does not re-create the default checklist after it was deleted', async () => {
    const storage = memoryStorage();
    const store = new ChecklistStore(new MemoryBackend(storage));
    await store.init();
    const [file] = await store.listChecklists();
    await store.deleteChecklist(file.id);
    await new ChecklistStore(new MemoryBackend(storage)).init();
    expect(await store.listChecklists()).toHaveLength(0);
  });

  it('saves checklists, refuses duplicate ids and reports broken files', async () => {
    const backend = new MemoryBackend(memoryStorage());
    const store = new ChecklistStore(backend);
    await store.init();
    const mine = { ...DEFAULT_CHECKLISTS[0], id: 'mine', name: 'Mine' };
    const id = await store.saveChecklist(null, mine);
    await expect(store.saveChecklist(null, mine)).rejects.toThrow(/already uses the id/);
    await store.saveChecklist(id, { ...mine, items: mine.items.slice(0, 2) });
    await backend.createFile('checklists', 'broken.json', '{ nope', 'application/json');
    const files = await store.listChecklists();
    expect(files.find((f) => f.id === id)?.checklist?.items).toHaveLength(2);
    expect(files.find((f) => f.fileName === 'broken.json')?.error).toMatch(/Invalid JSON/);
  });

  it('persists settings', async () => {
    const store = new ChecklistStore(new MemoryBackend(memoryStorage()));
    await store.init();
    await store.saveSettings({ ...DEFAULT_SETTINGS, disabledChecklists: ['kiss-sidewinder-pre-dive'], cellDeviationThreshold: 8 });
    expect((await store.loadSettings()).settings).toMatchObject({
      disabledChecklists: ['kiss-sidewinder-pre-dive'],
      cellDeviationThreshold: 8,
    });
  });

  it('enables every checklist by default', async () => {
    const store = new ChecklistStore(new MemoryBackend(memoryStorage()));
    await store.init();
    const { settings } = await store.loadSettings();
    const ids = (await store.listChecklists()).map((f) => f.checklist!.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => isChecklistEnabled(settings, id))).toBe(true);
  });

  it('turns an older list of enabled checklists into switched-off ones', async () => {
    const backend = new MemoryBackend(memoryStorage());
    const store = new ChecklistStore(backend);
    await store.init();
    const kiss = (await store.listChecklists())[0].checklist!;
    await store.saveChecklist(null, { ...kiss, id: 'other', name: 'Other' });
    const file = (await backend.listFiles('root')).find((f) => f.name === 'settings.json')!;
    await backend.updateFile(file.id, { content: JSON.stringify({ enabledChecklists: [kiss.id] }) });
    const { settings } = await store.loadSettings();
    expect(settings.disabledChecklists).toEqual(['other']);
    expect(isChecklistEnabled(settings, kiss.id)).toBe(true);
    // Saved, so it happens once.
    expect(await backend.readText(file)).toContain('"disabledChecklists"');
  });
});
