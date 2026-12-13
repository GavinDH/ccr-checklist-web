/*
 * Reads millivolt values from a photo of a dive computer (e.g. a Shearwater
 * showing cell mV). Runs fully in the browser with tesseract.js, served by
 * this app from /ocr (no external service, nothing leaves the device).
 *
 * The result is only a suggestion: the values are filled in for the diver to
 * check against the screen before confirming the step.
 */

import type { CellCount } from './types';

/** Plausible millivolt ranges per calibration phase. */
const RANGE = {
  air: { min: 5, max: 25 },
  oxygen: { min: 25, max: 130 },
} as const;

/** A recognised word with its position in the image. */
export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
}

export interface MillivoltReading {
  /** One value per cell, left to right as on the screen, or null when not enough values were found. */
  values: string[] | null;
  /** Every number recognised in the photo, top to bottom, for display. */
  numbers: string[];
}

const NUMBER = /^\d{1,3}(?:[.,]\d{1,2})?$/;
const cx = (w: OcrWord) => (w.x0 + w.x1) / 2;
const cy = (w: OcrWord) => (w.y0 + w.y1) / 2;

function overlap(a: OcrWord, b: OcrWord): number {
  const w = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const h = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const area = (o: OcrWord) => Math.max(1, (o.x1 - o.x0) * (o.y1 - o.y0));
  return (w * h) / Math.min(area(a), area(b));
}

/**
 * Picks the cell millivolts out of recognised words (possibly from several
 * recognition passes):
 * - only whole numbers like `10.2` or `48` within the phase's plausible range;
 * - numbers with a decimal point (how computers show mV) win over whole
 *   numbers such as the time or depth;
 * - the `cellCount` values must sit on one row; they are returned left to
 *   right, so a tilted photo still maps C1, C2, C3 correctly.
 */
export function pickMillivolts(words: OcrWord[], cellCount: CellCount, phase: 'air' | 'oxygen'): MillivoltReading {
  // Merge passes: the same spot read twice keeps the more confident reading.
  const unique: OcrWord[] = [];
  for (const w of words
    .map((w) => ({ ...w, text: w.text.trim().replace(',', '.') }))
    .filter((w) => NUMBER.test(w.text))
    .sort((a, b) => b.confidence - a.confidence)) {
    if (!unique.some((u) => overlap(u, w) > 0.5)) unique.push(w);
  }
  const numbers = [...unique].sort((a, b) => cy(a) - cy(b) || cx(a) - cx(b)).map((w) => w.text);

  const { min, max } = RANGE[phase];
  const inRange = unique.filter((w) => Number(w.text) >= min && Number(w.text) <= max);
  const decimals = inRange.filter((w) => w.text.includes('.'));
  const candidates = decimals.length >= cellCount ? decimals : inRange;
  if (candidates.length < cellCount) return { values: null, numbers };

  // The tightest row: for each candidate, its nearest neighbours vertically.
  let best: OcrWord[] | null = null;
  let bestSpread = Infinity;
  for (const anchor of candidates) {
    const row = [...candidates].sort((a, b) => Math.abs(cy(a) - cy(anchor)) - Math.abs(cy(b) - cy(anchor))).slice(0, cellCount);
    const spread = Math.max(...row.map((w) => Math.abs(cy(w) - cy(anchor))));
    if (spread < bestSpread) {
      bestSpread = spread;
      best = row;
    }
  }
  const height = Math.max(...best!.map((w) => w.y1 - w.y0));
  // Values further apart vertically than ~1.5 text heights are not one row.
  if (bestSpread > height * 1.5) return { values: null, numbers };
  return { values: best!.sort((a, b) => cx(a) - cx(b)).map((w) => w.text), numbers };
}

type Worker = Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>;
let workerPromise: Promise<{ worker: Worker; psm: typeof import('tesseract.js').PSM }> | null = null;

/** Starts (once) the OCR engine. It is a few MB and only downloaded when first used. */
function getWorker() {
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

/**
 * Recognises numbers in a prepared image (see `prepareForOcr`). Two passes
 * with different page layouts: one finds scattered numbers, the other reads
 * rows; each catches values the other sometimes misses.
 */
export async function recognizeNumbers(image: HTMLCanvasElement): Promise<OcrWord[]> {
  const { worker, psm } = await getWorker();
  const words: OcrWord[] = [];
  for (const mode of [psm.SPARSE_TEXT, psm.SINGLE_BLOCK]) {
    await worker.setParameters({ tessedit_char_whitelist: '0123456789.,', tessedit_pageseg_mode: mode, user_defined_dpi: '300' });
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
