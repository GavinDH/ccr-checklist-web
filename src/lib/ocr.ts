/*
 * Reads cell millivolts from a dive computer screen (e.g. a Shearwater: line
 * 1 depth / time, line 2 the PPO2 per cell, line 3 the millivolts per cell).
 * Runs fully in the browser with tesseract.js, served by this app from /ocr
 * (no external service, nothing leaves the device).
 *
 * The result is only a suggestion: the values are filled in for the diver to
 * check against the screen before confirming the step.
 */

import { splitNumbers } from './image';
import type { CellCount } from './types';

/** Plausible millivolt ranges per calibration phase. */
const RANGE = {
  air: { min: 5, max: 25 },
  oxygen: { min: 25, max: 130 },
} as const;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A recognised word with its position in the image. */
export interface OcrWord extends Box {
  text: string;
  confidence: number;
}

export interface MillivoltReading {
  /** One value per cell, left to right as on the screen, or null when not enough values were found. */
  values: string[] | null;
  /** Every number recognised, top to bottom, for display. */
  numbers: string[];
  /** Where the picked values are, in the same order as `values`. */
  boxes: Box[];
  /** Where every other recognised number is. */
  others: Box[];
}

const NUMBER = /^\d{1,3}(?:\.\d{1,2})?$/;
const cx = (w: Box) => (w.x0 + w.x1) / 2;
const cy = (w: Box) => (w.y0 + w.y1) / 2;

function overlap(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const h = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const area = (o: Box) => Math.max(1, (o.x1 - o.x0) * (o.y1 - o.y0));
  return (w * h) / Math.min(area(a), area(b));
}

/**
 * Reads a number the way a dive computer shows millivolts (one decimal). A
 * lost decimal point is put back when only that makes it plausible: "126"
 * in air is 12.6 mV.
 */
function asMillivolts(text: string, phase: 'air' | 'oxygen'): string | null {
  const { min, max } = RANGE[phase];
  const n = Number(text);
  if (n >= min && n <= max) return text;
  if (/^\d{2,4}$/.test(text)) {
    const fixed = n / 10;
    if (fixed >= min && fixed <= max) return fixed.toFixed(1);
  }
  return null;
}

/**
 * Picks the cell millivolts out of recognised words (possibly from several
 * recognition passes):
 * - only whole numbers like `10.2` or `48` within the phase's plausible range;
 * - numbers with a decimal point (how computers show mV) win over whole
 *   numbers such as the time or depth;
 * - the `cellCount` values must sit on one row; when several rows qualify the
 *   lowest wins (millivolts are the bottom line on a Shearwater);
 * - values are returned left to right, so a tilted photo still maps C1, C2, C3
 *   correctly.
 */
export function pickMillivolts(words: OcrWord[], cellCount: CellCount, phase: 'air' | 'oxygen'): MillivoltReading {
  // Merge passes: the same spot read twice keeps the more confident reading.
  const unique: OcrWord[] = [];
  for (const w of words
    .map((w) => ({ ...w, text: w.text.trim().replace(',', '.').replace(/^\.+|\.+$/g, '') }))
    .filter((w) => NUMBER.test(w.text))
    .sort((a, b) => b.confidence - a.confidence)) {
    if (!unique.some((u) => overlap(u, w) > 0.5)) unique.push(w);
  }
  const sorted = [...unique].sort((a, b) => cy(a) - cy(b) || cx(a) - cx(b));
  const numbers = sorted.map((w) => w.text);
  const none = { values: null, numbers, boxes: [], others: sorted.map(boxOf) };

  const inRange = unique.flatMap((w) => {
    const text = asMillivolts(w.text, phase);
    return text ? [{ ...w, text }] : [];
  });
  const decimals = inRange.filter((w) => w.text.includes('.'));
  const candidates = decimals.length >= cellCount ? decimals : inRange;
  if (candidates.length < cellCount) return none;

  // Rows: for each candidate, its nearest neighbours vertically.
  let best: OcrWord[] | null = null;
  for (const anchor of candidates) {
    const row = [...candidates].sort((a, b) => Math.abs(cy(a) - cy(anchor)) - Math.abs(cy(b) - cy(anchor))).slice(0, cellCount);
    const spread = Math.max(...row.map((w) => cy(w))) - Math.min(...row.map((w) => cy(w)));
    const height = Math.max(...row.map((w) => w.y1 - w.y0));
    // Values further apart vertically than ~1.5 text heights are not one row.
    if (spread > height * 1.5) continue;
    const rowY = row.reduce((s, w) => s + cy(w), 0) / row.length;
    const bestY = best ? best.reduce((s, w) => s + cy(w), 0) / best.length : -Infinity;
    if (rowY > bestY) best = row;
  }
  if (!best) return none;
  best.sort((a, b) => cx(a) - cx(b));
  return {
    values: best.map((w) => w.text),
    numbers,
    boxes: best.map(boxOf),
    others: sorted.filter((w) => !best.some((b) => overlap(b, w) > 0.5)).map(boxOf),
  };
}

const boxOf = (w: Box): Box => ({ x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1 });

type Tesseract = typeof import('tesseract.js');
type Worker = Awaited<ReturnType<Tesseract['createWorker']>>;
let workerPromise: Promise<{ worker: Worker; psm: Tesseract['PSM'] }> | null = null;

/** Starts (once) the OCR engine. It is a few MB and only downloaded when first used. */
export function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, OEM, PSM } = await import('tesseract.js');
      const base = new URL('ocr/', document.baseURI).href;
      const worker = await createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: `${base}worker.min.js`,
        corePath: base,
        langPath: base.replace(/\/$/, ''),
      });
      return { worker, psm: PSM };
    })();
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

export type Layout = 'sparse' | 'block' | 'line';

/**
 * Recognises numbers in a prepared (black on white) image, with their
 * positions. Several layouts can be tried; each catches values the others
 * sometimes miss: `sparse` for scattered numbers in a full photo, `block`
 * for rows, `line` for a single line such as the camera's guide box.
 */
export async function recognizeNumbers(image: HTMLCanvasElement, layouts: Layout[] = ['sparse', 'block']): Promise<OcrWord[]> {
  const { worker, psm } = await getWorker();
  const modes = { sparse: psm.SPARSE_TEXT, block: psm.SINGLE_BLOCK, line: psm.SINGLE_LINE };
  const words: OcrWord[] = [];
  for (const layout of layouts) {
    await worker.setParameters({ tessedit_char_whitelist: '0123456789.,', tessedit_pageseg_mode: modes[layout], user_defined_dpi: '300' });
    const { data } = await worker.recognize(image, {}, { blocks: true });
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          for (const w of line.words) words.push({ text: w.text, confidence: w.confidence, ...w.bbox });
        }
      }
    }
  }
  return words;
}

/**
 * Reads the numbers on one line of black-on-white text, such as the camera's
 * guide box around the millivolts. Each number is found from the pixels and
 * read separately, so close values are not merged. Positions are in `line`.
 */
export async function readLine(line: HTMLCanvasElement): Promise<OcrWord[]> {
  const pieces = splitNumbers(line).slice(0, 8);
  if (!pieces.length) return [];
  const { worker, psm } = await getWorker();
  await worker.setParameters({ tessedit_char_whitelist: '0123456789.,', tessedit_pageseg_mode: psm.SINGLE_LINE, user_defined_dpi: '300' });
  const words: OcrWord[] = [];
  for (const { group, canvas } of pieces) {
    const { data } = await worker.recognize(canvas);
    const text = data.text.replace(/\s+/g, '');
    if (text) words.push({ ...group, text, confidence: data.confidence });
  }
  return words;
}

/**
 * Steadies live readings: a camera gives a new (sometimes misread) result
 * every frame, so a reading is only offered once the same values were seen
 * in at least `need` of the last `window` frames.
 */
export class ReadingVoter {
  private recent: (string | null)[] = [];
  constructor(
    private need = 2,
    private window = 6,
  ) {}

  add(values: string[] | null) {
    this.recent.push(values ? values.join(' ') : null);
    if (this.recent.length > this.window) this.recent.shift();
  }

  /** The most frequent recent reading, if it was seen often enough. */
  stable(): string[] | null {
    const counts = new Map<string, number>();
    let best: string | null = null;
    // Later frames win ties: walk from oldest to newest with >=.
    for (const key of this.recent) {
      if (!key) continue;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      if (!best || n >= (counts.get(best) ?? 0)) best = key;
    }
    return best && (counts.get(best) ?? 0) >= this.need ? best.split(' ') : null;
  }

  reset() {
    this.recent = [];
  }
}
