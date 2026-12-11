import { describe, expect, it } from 'vitest';
import { newRun } from '../lib/runFormat';
import { DEFAULT_SETTINGS } from '../lib/types';
import { ChecklistStore } from '../storage/ChecklistStore';
import { DemoBackend } from '../storage/DemoBackend';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

describe('ChecklistStore', () => {
  it('bootstraps the folder and runs a checklist end to end', async () => {
    const backend = new DemoBackend(memoryStorage());
    const store = new ChecklistStore(backend);
    await store.init();

    const rootFiles = (await backend.listFiles('root')).map((f) => f.name).sort();
    expect(rootFiles).toEqual(['README.md', 'settings.json']);
    const { settings } = await store.loadSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);

    const templates = await store.listTemplates();
    expect(templates).toHaveLength(1);
    const tpl = templates[0];

    let run = newRun({ template: tpl.template!, templateId: tpl.id, templateName: tpl.fileName, operator: 'Sam' });
    run = await store.saveRun(run, settings);
    expect(run.id).toBeTruthy();

    let runs = await store.listRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('in_progress');
    expect(runs[0].fileName).toMatch(/IN PROGRESS\.md$/);

    const firstItem = tpl.template!.sections[0].items[0];
    run.items[firstItem.id].status = 'done';
    run = { ...run, status: 'completed', finishedAt: new Date().toISOString() };
    await store.saveRun(run, settings);

    runs = await store.listRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('completed');
    expect(runs[0].fileName).toMatch(/COMPLETED\.md$/);

    const loaded = await store.loadRun(run.id);
    expect(loaded.items[firstItem.id].status).toBe('done');
    expect(backend.rawContent(run.id)).toContain('✅ COMPLETED');
  });

  it('does not re-create the example template after it was deleted', async () => {
    const storage = memoryStorage();
    const store = new ChecklistStore(new DemoBackend(storage));
    await store.init();
    const [tpl] = await store.listTemplates();
    await store.deleteTemplate(tpl.id);
    await new ChecklistStore(new DemoBackend(storage)).init();
    expect(await store.listTemplates()).toHaveLength(0);
  });

  it('saves templates and refuses duplicates', async () => {
    const store = new ChecklistStore(new DemoBackend(memoryStorage()));
    await store.init();
    const id = await store.saveTemplate(null, 'Mine.md', '# Mine\n- a\n');
    await expect(store.saveTemplate(null, 'Mine.md', '# x')).rejects.toThrow(/already exists/);
    await store.saveTemplate(id, 'Mine.md', '# Mine\n- a\n- b\n');
    const mine = (await store.listTemplates()).find((t) => t.id === id)!;
    expect(mine.template!.sections[0].items).toHaveLength(2);
  });

  it('persists settings', async () => {
    const store = new ChecklistStore(new DemoBackend(memoryStorage()));
    await store.init();
    await store.saveSettings({ ...DEFAULT_SETTINGS, appTitle: 'Hangar 3' });
    expect((await store.loadSettings()).settings.appTitle).toBe('Hangar 3');
  });
});
