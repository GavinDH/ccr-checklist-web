import { describe, expect, it } from 'vitest';
import { DEFAULT_CHECKLISTS, normalizeChecklist } from '../lib/checklists';
import { pickMillivolts, type OcrWord } from '../lib/ocr';
import { parseSession, serializeSession } from '../lib/sessionFile';
import { addPhoto, completeItem, newSession, photoPairSeconds, removePhoto } from '../lib/sessions';
import type { PhotoRef } from '../lib/types';
import { ChecklistStore } from '../storage/ChecklistStore';
import { DemoBackend } from '../storage/DemoBackend';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

const word = (text: string, x: number, y: number, confidence = 90, h = 60): OcrWord => ({
  text,
  x0: x - 80,
  x1: x + 80,
  y0: y - h / 2,
  y1: y + h / 2,
  confidence,
});

describe('picking millivolts from recognised words', () => {
  it('takes the row of decimal values in range, left to right', () => {
    const words = [
      word('10', 200, 100), // time
      word('42', 900, 100),
      word('9.8', 1300, 800),
      word('10.2', 500, 800),
      word('10.5', 900, 800),
      word('0.21', 900, 1100), // PPO2
    ];
    expect(pickMillivolts(words, 3, 'air')).toEqual({
      values: ['10.2', '10.5', '9.8'],
      numbers: ['10', '42', '10.2', '10.5', '9.8', '0.21'],
    });
  });

  it('keeps cell order on a tilted photo', () => {
    const words = [word('47.9', 1306, 792), word('48.6', 486, 849), word('49.1', 896, 821), word('1.0', 896, 1100)];
    expect(pickMillivolts(words, 3, 'oxygen').values).toEqual(['48.6', '49.1', '47.9']);
  });

  it('merges two passes, keeping the more confident reading of a spot', () => {
    const words = [
      word('48.6', 500, 800, 60),
      word('48,6', 500, 802, 95),
      word('649.1479', 900, 800, 40), // merged junk is not a number
      word('49.1', 900, 800, 92),
      word('47.9', 1300, 800, 91),
    ];
    expect(pickMillivolts(words, 3, 'oxygen').values).toEqual(['48.6', '49.1', '47.9']);
  });

  it('falls back to whole numbers, and gives up when values do not line up or are too few', () => {
    expect(pickMillivolts([word('11', 500, 800), word('12', 900, 800), word('10', 1300, 800)], 3, 'air').values).toEqual(['11', '12', '10']);
    expect(pickMillivolts([word('10.2', 500, 800), word('10.5', 900, 800)], 3, 'air').values).toBeNull();
    expect(pickMillivolts([word('10.2', 500, 200), word('10.5', 900, 800), word('9.8', 1300, 1400)], 3, 'air').values).toBeNull();
    expect(pickMillivolts([], 3, 'oxygen')).toEqual({ values: null, numbers: [] });
    // Oxygen values are not taken for an air reading.
    expect(pickMillivolts([word('48.6', 500, 800), word('49.1', 900, 800), word('47.9', 1300, 800)], 3, 'air').values).toBeNull();
  });
});

describe('photos in a session', () => {
  const checklist = DEFAULT_CHECKLISTS[0];
  const negative = checklist.items.find((i) => i.id.includes('negative'))!;

  it('marks the pressure checks of the default checklist for before/after photos', () => {
    expect(checklist.items.filter((i) => i.photoPair?.enabled).map((i) => i.title)).toEqual([
      'Perform negative check on air',
      'Perform positive check',
    ]);
    const normalized = normalizeChecklist({ ...checklist, items: [{ title: 'x', photoPair: { enabled: true, waitMinutes: '3' } }] }, 'x');
    expect(normalized.items[0].photoPair).toEqual({ enabled: true, waitMinutes: 3 });
  });

  it('links photos to items and writes them into the readable file', () => {
    const photo = (role: PhotoRef['role'], takenAt: string, fileId: string): PhotoRef => ({
      fileId,
      fileName: `${role}.jpg`,
      takenAt,
      role,
    });
    let s = newSession({ checklist, mode: 'regular', diver: 'Sam', cellDeviationThreshold: 5 });
    s = addPhoto(s, negative.id, photo('before', '2026-12-12T10:00:00.000Z', 'p1'));
    s = addPhoto(s, negative.id, photo('after', '2026-12-12T10:02:05.000Z', 'p2'));
    s = addPhoto(s, negative.id, photo('screen', '2026-12-12T10:03:00.000Z', 'p3'));
    expect(photoPairSeconds(s.photos![negative.id])).toBe(125);
    s = removePhoto(s, negative.id, 'p3');
    s = completeItem(s, negative.id, null, null);

    const text = serializeSession(s);
    expect(text).toContain('**Photos** (in the Photos folder):');
    expect(text).toMatch(/📷 Before, .*: `before.jpg`/);
    expect(text).toContain('Time between before and after: 2 min 05 s');
    expect(parseSession(text, 'id').photos).toEqual(s.photos);
    expect(() => addPhoto({ ...s, status: 'completed' }, negative.id, photo('before', '', 'x'))).toThrow();
  });

  it('stores photos as files and removes them with the session', async () => {
    const backend = new DemoBackend(memoryStorage());
    const store = new ChecklistStore(backend);
    await store.init();
    let session = await store.saveSession(newSession({ checklist, mode: 'guided', diver: 'Sam', cellDeviationThreshold: 5 }));
    const image = new Blob([new Uint8Array([0xff, 0xd8, 0, 1, 2, 250, 0xff, 0xd9])], { type: 'image/jpeg' });

    const ref = await store.savePhoto(session, negative, image, 'before', {}, new Date(2026, 11, 12, 10, 5, 9));
    expect(ref.fileName).toMatch(/ - Kiss Sidewinder Protec - 8 Perform negative check on air - before 100509\.jpg$/);
    const back = await store.photoBlob(ref.fileId);
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(new Uint8Array(await image.arrayBuffer()));

    session = await store.saveSession(addPhoto(session, negative.id, ref));
    expect(await backend.listFiles('photos')).toHaveLength(1);
    await store.deleteSession(session.id);
    expect(await backend.listFiles('photos')).toHaveLength(0);
    expect(await backend.listFiles('sessions')).toHaveLength(0);
  });
});
