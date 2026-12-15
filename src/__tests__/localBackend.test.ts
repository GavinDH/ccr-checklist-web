import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, parseBackup } from '../lib/backup';
import { ChecklistStore } from '../storage/ChecklistStore';
import { LocalBackend } from '../storage/LocalBackend';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

beforeEach(async () => {
  (globalThis as { localStorage?: unknown }).localStorage = memoryStorage();
  await new Promise((resolve) => {
    const r = indexedDB.deleteDatabase('ccr-checklist');
    r.onsuccess = r.onerror = () => resolve(null);
  });
});

describe('LocalBackend', () => {
  it('keeps text and photos, and survives reopening', async () => {
    const backend = new LocalBackend();
    const store = new ChecklistStore(backend);
    await store.init();
    expect((await backend.listFiles('root')).map((f) => f.name)).toEqual(['settings.json']);
    expect(await store.listChecklists()).toHaveLength(1);

    const note = await backend.createFile('sessions', 'a.md', '# hello', 'text/markdown', { status: 'ongoing' });
    await backend.updateFile(note.id, { name: 'b.md', content: '# changed' });
    const photo = await backend.createBinaryFile('photos', 'p.jpg', new Blob([new Uint8Array([1, 2, 3])]), 'image/jpeg');

    const again = new LocalBackend();
    await again.init();
    const [session] = await again.listFiles('sessions');
    expect(session).toMatchObject({ id: note.id, name: 'b.md', appProperties: { status: 'ongoing' } });
    expect(await again.readText(session)).toBe('# changed');
    expect([...new Uint8Array(await (await again.readBlob(photo.id)).arrayBuffer())]).toEqual([1, 2, 3]);

    await again.trashFile(photo.id);
    expect(await again.listFiles('photos')).toEqual([]);
  });

  it('backs up and restores everything', async () => {
    const backend = new LocalBackend();
    await new ChecklistStore(backend).init();
    await backend.createFile('sessions', 's.md', 'text', 'text/markdown');
    await backend.createBinaryFile('photos', 'p.jpg', new Blob([new Uint8Array([9, 8])]), 'image/jpeg');

    const backup = parseBackup(JSON.stringify(makeBackup(await backend.exportAll())));
    expect(backup.files).toHaveLength(4);

    await backend.createFile('sessions', 'later.md', 'gone after restore', 'text/markdown');
    await backend.replaceAll(backup.files);
    expect((await backend.listFiles('sessions')).map((f) => f.name)).toEqual(['s.md']);
    const [photo] = await backend.listFiles('photos');
    expect([...new Uint8Array(await (await backend.readBlob(photo.id)).arrayBuffer())]).toEqual([9, 8]);
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('nope')).toThrow(/not JSON/);
    expect(() => parseBackup('{"files":[]}')).toThrow(/not a CCR Checklist backup/);
    expect(() =>
      parseBackup(JSON.stringify({ app: 'ccr-checklist', version: 1, exportedAt: '', files: [{ folder: 'x', name: 'a' }] })),
    ).toThrow(/damaged/);
  });

  it('moves the old demo data over once', async () => {
    localStorage.setItem(
      'ccr-demo-files',
      JSON.stringify([
        { id: 'x', folder: 'root', name: 'settings.json', mimeType: 'application/json', modifiedTime: '2026-01-01T00:00:00Z', content: '{}' },
        { id: 'y', folder: 'photos', name: 'p.jpg', mimeType: 'image/jpeg', modifiedTime: '2026-01-01T00:00:00Z', content: btoa('\u0001\u0002') },
      ]),
    );
    const backend = new LocalBackend();
    await backend.init();
    expect(localStorage.getItem('ccr-demo-files')).toBeNull();
    const [photo] = await backend.listFiles('photos');
    expect([...new Uint8Array(await (await backend.readBlob(photo.id)).arrayBuffer())]).toEqual([1, 2]);
  });
});
