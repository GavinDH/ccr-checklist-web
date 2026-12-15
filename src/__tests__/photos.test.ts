import { describe, expect, it } from 'vitest';
import { DEFAULT_CHECKLISTS, normalizeChecklist } from '../lib/checklists';
import { millivoltsOutOfRange, pickMillivolts, type OcrWord } from '../lib/ocr';
import { CellVoter, findRows, shapes, typicalDigitWidth } from '../lib/scan';
import { parseSession, serializeSession } from '../lib/sessionFile';
import { addPhoto, completeItem, newSession, photoPairSeconds, removePhoto } from '../lib/sessions';
import type { PhotoRef } from '../lib/types';
import { ChecklistStore } from '../storage/ChecklistStore';
import { MemoryBackend } from '../storage/MemoryBackend';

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
    expect(pickMillivolts(words, 3, 'air')).toMatchObject({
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
    expect(pickMillivolts([], 3, 'oxygen')).toEqual({ values: null, numbers: [], boxes: [], others: [] });
    // Oxygen values are not taken for an air reading.
    expect(pickMillivolts([word('48.6', 500, 800), word('49.1', 900, 800), word('47.9', 1300, 800)], 3, 'air').values).toBeNull();
  });
});

describe('reading the millivolts row', () => {
  it('prefers the bottom row (line 3: millivolts below the PPO2)', () => {
    const words = [
      word('12.0', 300, 200), // a row of plausible-looking numbers higher up
      word('12.1', 700, 200),
      word('12.2', 1100, 200),
      word('11.8', 300, 800),
      word('10.0', 700, 800),
      word('12.6', 1100, 800),
    ];
    expect(pickMillivolts(words, 3, 'air').values).toEqual(['11.8', '10.0', '12.6']);
  });

  it('puts back a lost decimal point when that makes the value plausible', () => {
    const words = [word('11.8', 300, 800), word('10.0', 700, 800), word('126', 1100, 800)];
    expect(pickMillivolts(words, 3, 'air').values).toEqual(['11.8', '10.0', '12.6']);
    const oxygen = [word('486', 300, 800), word('49.1', 700, 800), word('47.9', 1100, 800)];
    expect(pickMillivolts(oxygen, 3, 'oxygen').values).toEqual(['48.6', '49.1', '47.9']);
  });

  it('returns the boxes of the picked values for the camera overlay', () => {
    const r = pickMillivolts([word('9.8', 1100, 800), word('10.2', 300, 800), word('10.5', 700, 800), word('0', 300, 100)], 3, 'air');
    expect(r.boxes.map((b) => (b.x0 + b.x1) / 2)).toEqual([300, 700, 1100]);
    expect(r.others).toHaveLength(1);
  });
});

/** Draws filled rectangles into a black/white ink map. */
function inkMap(width: number, height: number, rects: [number, number, number, number][]) {
  const ink = new Uint8Array(width * height);
  for (const [x0, y0, x1, y1] of rects) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) ink[y * width + x] = 1;
  return ink;
}

describe('expected millivolt ranges', () => {
  it('reads air values only between 6.5 and 13 mV, oxygen only above 30 mV', () => {
    const row = (a: string, b: string, c: string) => [word(a, 300, 800), word(b, 700, 800), word(c, 1100, 800)];
    expect(pickMillivolts(row('6.5', '9.8', '13.0'), 3, 'air').values).toEqual(['6.5', '9.8', '13.0']);
    expect(pickMillivolts(row('6.4', '9.8', '10.0'), 3, 'air').values).toBeNull();
    expect(pickMillivolts(row('10.2', '13.1', '10.0'), 3, 'air').values).toBeNull();
    expect(pickMillivolts(row('30.0', '48.6', '61.2'), 3, 'oxygen').values).toEqual(['30.0', '48.6', '61.2']);
    expect(pickMillivolts(row('29.9', '48.6', '61.2'), 3, 'oxygen').values).toBeNull();
  });

  it('lists entered cells outside the expected range', () => {
    expect(millivoltsOutOfRange({ c1: '10.2', c2: '14.1', c3: '6.2' }, 'air')).toEqual(['C2 14.1 mV', 'C3 6.2 mV']);
    expect(millivoltsOutOfRange({ c1: '48.6', c2: '28', c3: '' }, 'oxygen')).toEqual(['C2 28 mV']);
    expect(millivoltsOutOfRange({ c1: '9,8', c2: 'x' }, 'air')).toEqual([]);
    expect(millivoltsOutOfRange(undefined, 'oxygen')).toEqual([]);
  });
});

describe('finding the numbers on a row', () => {
  // "11.8  10.0  12.6"-like row: digits 40 px tall, 6 px apart, a decimal
  // point on the baseline, 30 px between numbers.
  const digit = (x: number, y = 20, wide = 14): [number, number, number, number] => [x, y, x + wide, y + 39];
  const dot = (x: number, y = 20): [number, number, number, number] => [x, y + 33, x + 5, y + 39];
  const number = (x: number, y = 20): [number, number, number, number][] => [digit(x, y, 6), digit(x + 12, y, 6), dot(x + 24, y), digit(x + 35, y)];
  const row = [...number(30), ...number(110), ...number(190)];
  const rowsOf = (rects: [number, number, number, number][], width = 300, height = 100) =>
    findRows(shapes(inkMap(width, height, rects), width, height).shapes, width, height);

  it('finds three numbers with their decimal points', () => {
    const rows = rowsOf(row);
    expect(rows).toHaveLength(1);
    expect(rows[0].numbers.map((n) => n.pattern)).toEqual(['dd.d', 'dd.d', 'dd.d']);
    expect(rows[0].numbers.map((n) => [n.x0, n.x1])).toEqual([
      [30, 79],
      [110, 159],
      [190, 239],
    ]);
  });

  it('ignores a label above the numbers and ink at the edges', () => {
    const rows = rowsOf([
      ...row,
      [30, 4, 200, 12], // label fragment above
      [292, 0, 299, 99], // bezel at the right edge
      [0, 30, 8, 69], // cut-off digit at the left edge
    ]);
    const numbers = rows.filter((r) => r.numbers.length >= 3);
    expect(numbers).toHaveLength(1);
    expect(numbers[0].numbers.map((n) => n.pattern)).toEqual(['dd.d', 'dd.d', 'dd.d']);
  });

  it('keeps a tilted row together and tells two rows apart', () => {
    // Each number a little lower than the one before (a tilted phone), plus a
    // second row of numbers well above it.
    const tilted = [...number(30, 50), ...number(110, 54), ...number(190, 58)];
    const upper = [digit(40, 2, 10), digit(60, 2, 10), digit(140, 2, 10), digit(160, 2, 10)].map(
      ([x0, y0, x1]) => [x0, y0, x1, y0 + 29] as [number, number, number, number],
    );
    const rows = rowsOf([...tilted, ...upper], 300, 110);
    const main = rows.find((r) => r.numbers.length === 3);
    expect(main?.numbers.map((n) => n.pattern)).toEqual(['dd.d', 'dd.d', 'dd.d']);
    expect(rows.length).toBe(2);
  });

  it('finds nothing on an empty picture', () => {
    expect(rowsOf([])).toEqual([]);
  });
});

describe('steadying live readings per cell', () => {
  it('offers each cell\'s most frequent value once it is clearly ahead', () => {
    const voter = new CellVoter(3, 10);
    voter.add(['11.8', '10.0', '12.6']);
    voter.add(['1.8', '10.0', '12.6']);
    voter.add(['11.8', '10.0', '12.6']);
    expect(voter.stable()).toBeNull(); // C1 seen twice only
    voter.add(['11.8', '10.0', '12.7']);
    voter.add(null); // frames without a reading don't count against it
    expect(voter.stable()).toEqual(['11.8', '10.0', '12.6']);
    voter.reset();
    expect(voter.stable()).toBeNull();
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
    const backend = new MemoryBackend(memoryStorage());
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

describe('typicalDigitWidth', () => {
  it('is the width of a wide digit even when most digits are 1s', () => {
    // "11.1 10.0 10.3" from a real Shearwater frame: 1s about 21, others about 35.
    expect(typicalDigitWidth([22, 22, 21, 20, 35, 21, 34, 20, 34], 89)).toBeGreaterThanOrEqual(34);
    // 1s and 0s only a little apart (27–35 against 44–46), with a touching "10" (82).
    expect(typicalDigitWidth([27, 46, 44, 82, 27, 35, 46, 32], 112)).toBe(46);
  });

  it('ignores touching pairs', () => {
    expect(typicalDigitWidth([32, 31, 30, 24, 44, 43, 68, 42], 94)).toBe(43);
  });

  it('copes with a row of only 1s or no 1s', () => {
    expect(typicalDigitWidth([20, 21, 22, 21, 20, 22], 90)).toBeGreaterThan(30);
    expect(typicalDigitWidth([40, 42, 41, 43], 90)).toBe(42);
    expect(typicalDigitWidth([], 90)).toBe(45);
  });
});
