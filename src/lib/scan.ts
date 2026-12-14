/*
 * Live scanning of cell millivolts from camera frames.
 *
 * A frame is turned black-on-white, then split into connected shapes. Shapes
 * of digit height that share a baseline form a row (this copes with a tilted
 * phone); short shapes such as label fragments are dropped; small filled
 * squares on the baseline are decimal points. Each number is read with
 * tesseract, and the reading is checked against the shapes: when digits were
 * lost (a "1" is easily dropped), the digits are read one by one. The decimal
 * point is placed where the shapes say it is.
 */

import { binarize, loadImage, pooledCanvas, prepareForOcr, type BinarizeOptions } from './image';
import { pickMillivolts, recognizeNumbers, runOcr, type Box, type OcrWord } from './ocr';
import type { CellCount } from './types';

export interface Shape extends Box {
  area: number;
  label: number;
}

/** Connected shapes (8-connected) of ink; `labels[p]` is the shape of pixel p (0 for none). */
export function shapes(ink: Uint8Array, width: number, height: number): { labels: Int32Array; shapes: Shape[] } {
  const labels = new Int32Array(width * height);
  const stack = new Int32Array(width * height);
  const found: Shape[] = [];
  let next = 1;
  for (let p = 0; p < ink.length; p++) {
    if (!ink[p] || labels[p]) continue;
    const s: Shape = { x0: width, y0: height, x1: 0, y1: 0, area: 0, label: next };
    let sp = 0;
    stack[sp++] = p;
    labels[p] = next;
    while (sp) {
      const q = stack[--sp];
      const x = q % width;
      const y = (q - x) / width;
      s.area++;
      if (x < s.x0) s.x0 = x;
      if (x > s.x1) s.x1 = x;
      if (y < s.y0) s.y0 = y;
      if (y > s.y1) s.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const n = ny * width + nx;
          if (ink[n] && !labels[n]) {
            labels[n] = next;
            stack[sp++] = n;
          }
        }
      }
    }
    found.push(s);
    next++;
  }
  return { labels, shapes: found };
}

const h = (s: Box) => s.y1 - s.y0 + 1;
const w = (s: Box) => s.x1 - s.x0 + 1;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** One number on a row: its digit shapes and decimal point, left to right. */
export interface NumberShapes extends Box {
  parts: Shape[];
  /** 'd' for a digit shape, '.' for a decimal point, in x order. */
  pattern: string;
  /** Rows above this belong to something else (e.g. a label touching a digit). */
  clipTop: number;
}

export interface Row {
  /** Typical digit height. */
  height: number;
  y0: number;
  y1: number;
  numbers: NumberShapes[];
}

/**
 * Groups shapes into rows of numbers. Shapes touching the left or right edge
 * (bezel, cut-off numbers) or the top or bottom edge (cut-off digits) are
 * ignored.
 */
export function findRows(all: Shape[], width: number, height: number): Row[] {
  const inside = all.filter((s) => s.x0 > 0 && s.x1 < width - 1 && s.y0 > 0 && s.y1 < height - 1);
  const tall = inside.filter((s) => h(s) >= 12 && w(s) <= h(s) * 4 && s.area >= h(s) * 2).sort((a, b) => a.x0 - b.x0);

  // Chain shapes with aligned bottoms (tolerates a tilted line).
  const chains: Shape[][] = [];
  for (const s of tall) {
    let best: Shape[] | null = null;
    let bestDist = Infinity;
    for (const chain of chains) {
      const last = chain[chain.length - 1];
      const size = Math.max(h(last), h(s));
      const small = Math.min(h(last), h(s));
      const dist = Math.abs(s.y1 - last.y1);
      // Bottoms aligned, similar heights (a digit may carry a label fragment
      // on top, but not double height), and close enough horizontally.
      if (dist <= small * 0.3 && size <= small * 1.8 && s.x0 - last.x1 <= size * 2.5 && s.x0 > last.x0 && dist < bestDist) {
        best = chain;
        bestDist = dist;
      }
    }
    if (best) best.push(s);
    else chains.push([s]);
  }

  const rows: Row[] = [];
  for (const chain of chains) {
    if (chain.length < 2) continue;
    const H = median(chain.map(h));
    const top = median(chain.map((s) => s.y0));
    // Digits are about H tall; a much taller shape is a digit with a label
    // fragment attached (clipped below), a much shorter one is not a digit.
    const digits = chain.filter((s) => h(s) >= H * 0.6 && w(s) <= H * 2.6);
    if (digits.length < 2) continue;
    const baseline = (x: number) => {
      // Bottom of the nearest digits, for decimal points between them.
      const near = [...digits].sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - x) - Math.abs((b.x0 + b.x1) / 2 - x)).slice(0, 2);
      return near.reduce((sum, s) => sum + s.y1, 0) / near.length;
    };
    const dots = inside.filter((s) => {
      const size = Math.max(w(s), h(s));
      if (size > H * 0.38 || size < Math.max(2, H * 0.06) || s.area < w(s) * h(s) * 0.45) return false;
      if (w(s) > h(s) * 2.2 || h(s) > w(s) * 2.2) return false;
      const cx = (s.x0 + s.x1) / 2;
      if (cx < digits[0].x0 || cx > digits[digits.length - 1].x1) return false;
      return Math.abs(s.y1 - baseline(cx)) <= H * 0.18;
    });
    const parts = [...digits, ...dots].sort((a, b) => a.x0 - b.x0);

    // Split into numbers at gaps clearly wider than character spacing.
    const gaps = parts.slice(1).map((p, i) => p.x0 - parts[i].x1);
    const typical = median(gaps.filter((g) => g < H * 0.5));
    const splitAt = Math.max(H * 0.32, Math.min(H * 0.6, typical * 2.4));
    const numbers: Shape[][] = [[parts[0]]];
    parts.slice(1).forEach((p, i) => {
      // A decimal point belongs to the digits on both sides of it.
      const nextToDot = dots.includes(p) || dots.includes(parts[i]);
      if (gaps[i] > splitAt && !nextToDot) numbers.push([]);
      numbers[numbers.length - 1].push(p);
    });
    const clipTop = Math.max(0, top - Math.round(H * 0.12));
    rows.push({
      height: H,
      y0: clipTop,
      y1: Math.max(...digits.map((s) => s.y1)),
      numbers: numbers
        .filter((n) => n.some((s) => dots.indexOf(s) < 0))
        // Millivolts have one decimal: anything after the first digit past the
        // decimal point is something next to the number (text, dust, bezel).
        .map((n) => {
          const dot = n.findIndex((s) => dots.includes(s));
          return dot >= 0 && dot + 2 < n.length ? n.slice(0, dot + 2) : n;
        })
        .map((n) => ({
          x0: Math.min(...n.map((s) => s.x0)),
          y0: Math.max(clipTop, Math.min(...n.map((s) => s.y0))),
          x1: Math.max(...n.map((s) => s.x1)),
          y1: Math.max(...n.map((s) => s.y1)),
          parts: n,
          pattern: n.map((s) => (dots.includes(s) ? '.' : 'd')).join(''),
          clipTop,
        })),
    });
  }
  return rows;
}

/** Draws only the given shapes, black on white, scaled to a digit height the recogniser likes. */
function render(labels: Int32Array, width: number, box: Box, parts: Shape[], clipTop: number, digitHeight: number): HTMLCanvasElement {
  const keep = new Set(parts.map((p) => p.label));
  const bw = box.x1 - box.x0 + 1;
  const bh = box.y1 - box.y0 + 1;
  const { canvas: src, ctx: sctx } = pooledCanvas('scan-number-src', bw, bh);
  const img = sctx.createImageData(bw, bh);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const gy = box.y0 + y;
      const ink = gy >= clipTop && keep.has(labels[gy * width + box.x0 + x]);
      const i = (y * bw + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = ink ? 0 : 255;
      img.data[i + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);
  const scale = Math.min(3, digitHeight / bh);
  const pad = Math.round(digitHeight * 0.45);
  const { canvas: out, ctx } = pooledCanvas('scan-number', Math.round(bw * scale) + pad * 2, Math.round(bh * scale) + pad * 2);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, pad, pad, Math.round(bw * scale), Math.round(bh * scale));
  return out;
}

async function recognize(canvas: HTMLCanvasElement, single: boolean): Promise<{ text: string; confidence: number }> {
  const data = await runOcr(canvas, single ? '10' : '7', '0123456789.');
  return { text: data.text.replace(/\s+/g, ''), confidence: data.confidence };
}

/**
 * How many digits a shape probably holds: touching digits form one shape.
 * `digitWidth` is the width of a typical (not "1") digit.
 */
function digitsIn(s: Shape, digitWidth: number, rowHeight: number): number {
  // A shape much taller than the row carries something else (dust, glare);
  // its width says nothing about the number of digits.
  if (h(s) > rowHeight * 1.25) return 1;
  return Math.max(1, Math.round(w(s) / (digitWidth * 1.08)));
}

/** Reads one number, checking the result against its shapes. */
export async function readNumber(
  labels: Int32Array,
  width: number,
  row: Row,
  n: NumberShapes,
  digitWidth: number,
): Promise<{ text: string; confidence: number } | null> {
  const digitShapes = n.parts.filter((_, i) => n.pattern[i] === 'd');
  const expected = digitShapes.reduce((sum, s) => sum + digitsIn(s, digitWidth, row.height), 0);
  // Decimals counted from the right of the decimal point: the digit after it
  // is a shape of its own, while digits before it (two "1"s) may touch.
  const dotAt = n.pattern.indexOf('.');
  const decimals =
    dotAt < 0 ? 0 : n.parts.slice(dotAt + 1).reduce((sum, s, i) => sum + (n.pattern[dotAt + 1 + i] === 'd' ? digitsIn(s, digitWidth, row.height) : 0), 0);
  const place = (digits: string) =>
    decimals > 0 && decimals < digits.length ? `${digits.slice(0, digits.length - decimals)}.${digits.slice(-decimals)}` : digits;

  // A "1" is the only narrow upright digit: narrow shapes are 1s, and the
  // reader's other digits belong to the wide shapes, in order. This settles
  // the reader's usual mistakes: a dropped "1" ("1.8" for 11.8) or a wide
  // digit read as "1".
  const info = digitShapes.map((s) => {
    const count = digitsIn(s, digitWidth, row.height);
    // Narrow compared with the other digits of the row, not with its height:
    // fonts differ, and a condensed "8" can be narrow too.
    return { s, count, one: count === 1 && w(s) <= digitWidth * 0.8 && s.area >= w(s) * h(s) * 0.45 };
  });
  const wideDigits = info.filter((i) => !i.one).reduce((sum, i) => sum + i.count, 0);
  const assign = (digits: string): string | null => {
    const others = digits.replace(/1/g, '');
    if (others.length !== wideDigits) return null;
    let k = 0;
    return info.map((i) => (i.one ? '1' : others.slice(k, (k += i.count)))).join('');
  };

  const narrow = info.filter((i) => i.one).length;
  // A complete reading must agree with the shapes: narrow shapes are 1s and
  // a single wide shape is not.
  const agrees = (digits: string) => {
    let k = 0;
    return info.every((i) => {
      const part = digits.slice(k, (k += i.count));
      return i.one ? part === '1' : !(i.count === 1 && part === '1');
    });
  };

  // Small digits are sometimes read better at another size.
  for (const size of [72, 100, 52]) {
    const whole = await recognize(render(labels, width, n, n.parts, n.clipTop, size), false);
    const digits = whole.text.replace(/\D/g, '');
    if (digits.length === expected && agrees(digits)) return { text: place(digits), confidence: whole.confidence };
    // The reader dropped 1s: put them back where the narrow shapes are.
    if (narrow && digits.length < expected && (digits.match(/1/g)?.length ?? 0) <= narrow) {
      const assigned = assign(digits);
      if (assigned) return { text: place(assigned), confidence: whole.confidence };
    }
    // No narrow shape to check against (touching 1s count as one shape):
    // accept a reading with a digit for every shape.
    if (!narrow && digits.length > expected && digits.length <= expected + 2) {
      return { text: place(digits), confidence: whole.confidence };
    }
    if (row.height >= 70) break; // large digits: one try, then digit by digit
  }

  // Read the wide digit shapes one by one; narrow ones are 1s.
  let joined = '';
  let confidence = 100;
  for (const i of info) {
    if (i.one) {
      joined += '1';
      continue;
    }
    const r = await recognize(render(labels, width, i.s, [i.s], n.clipTop, 72), i.count === 1);
    const d = r.text.replace(/\D/g, '');
    if (d.length !== i.count || (i.count === 1 && d === '1')) return null;
    joined += d;
    confidence = Math.min(confidence, r.confidence);
  }
  return { text: place(joined), confidence };
}

export interface ScanResult {
  values: string[] | null;
  /** Digit height of the best row found, in source pixels (0 when none). */
  digitHeight: number;
  /** Boxes as fractions of the guide region (x 0..1 across, y 0..1 top to bottom; may reach outside). */
  picked: Box[];
  others: Box[];
}

/** Same number of decimals everywhere: "8 10.0 12.6" is a misread, "11.8 10.0 12.6" is not. */
function consistent(values: string[]): boolean {
  const decimals = (v: string) => (v.includes('.') ? v.split('.')[1].length : 0);
  return values.every((v) => decimals(v) === decimals(values[0]));
}

type Area = { x: number; y: number; width: number; height: number };

/**
 * The width of a digit other than "1" in this font, from the widths of a
 * row's digit shapes. Millivolts like "11.1 10.0 10.3" are mostly 1s, so a
 * plain median would be the width of a 1 and the 1s would no longer stand
 * out as narrow. Widths fall into narrow (1s) and wide groups: the median of
 * the wide group.
 */
export function typicalDigitWidth(widths: number[], rowHeight: number): number {
  // Ignore slivers, and touching pairs (about twice a digit's width).
  const real = widths.filter((x) => x >= rowHeight * 0.12);
  if (!real.length) return rowHeight * 0.5;
  const narrowest = Math.min(...real);
  const sorted = real.filter((x) => x <= narrowest * 2.2).sort((a, b) => a - b);
  // Two groups (1s and the rest): the split that separates them best.
  let split = -1;
  let bestScore = 0;
  const mean = (a: number[]) => a.reduce((t, x) => t + x, 0) / a.length;
  for (let i = 1; i < sorted.length; i++) {
    const lo = sorted.slice(0, i);
    const hi = sorted.slice(i);
    const ml = mean(lo);
    const mh = mean(hi);
    if (mh < ml * 1.2) continue; // not clearly two widths
    const score = lo.length * hi.length * (mh - ml) ** 2;
    if (score > bestScore) {
      bestScore = score;
      split = i;
    }
  }
  const group = split < 0 ? sorted : sorted.slice(split);
  const median = group[Math.floor(group.length / 2)];
  // One width only, and very slim for the height: all 1s ("11.1 11.1").
  if (split < 0 && median < rowHeight * 0.3) return median / 0.6;
  return median;
}

/** Reads rows of numbers in `area` (source pixels), trying rows in the given order. */
async function scanArea(
  source: CanvasImageSource,
  area: Area,
  lineWidth: number,
  focus: Area | undefined,
  order: (rows: Row[], k: number) => Row[],
  toResult: (b: Box) => Box,
  cellCount: CellCount,
  phase: 'air' | 'oxygen',
  /** How to turn the picture black and white (see `binarize`); `adaptive` in source pixels. */
  variant: Pick<BinarizeOptions, 'adaptive' | 'inkColour' | 'gamma'> = {},
): Promise<ScanResult> {
  const line = binarize(source, area, lineWidth, {
    ...variant,
    focus,
    poolKey: 'scan-line',
    adaptive: variant.adaptive && (variant.adaptive * lineWidth) / area.width,
  });
  const k = lineWidth / area.width;
  const ctx = line.getContext('2d', { willReadFrequently: true })!;
  const { data } = ctx.getImageData(0, 0, line.width, line.height);
  const ink = new Uint8Array(line.width * line.height);
  for (let i = 0; i < ink.length; i++) ink[i] = data[i * 4] < 128 ? 1 : 0;
  // A label right above a row can touch its digits and hide them inside one
  // big shape. Cut a thin line just above every row found, then look again.
  const first = findRows(shapes(ink, line.width, line.height).shapes, line.width, line.height);
  for (const r of first) {
    if (r.numbers.length < 2) continue;
    const x0 = Math.max(0, Math.min(...r.numbers.map((n) => n.x0)) - r.height * 2);
    const x1 = Math.min(line.width - 1, Math.max(...r.numbers.map((n) => n.x1)) + r.height * 2);
    for (let y = Math.max(0, r.y0 - 1); y <= r.y0; y++) ink.fill(0, y * line.width + x0, y * line.width + x1 + 1);
  }
  const { labels, shapes: all } = shapes(ink, line.width, line.height);
  const rows = order(
    findRows(all, line.width, line.height).filter((r) => r.numbers.length >= cellCount),
    k,
  );

  const seen: Box[] = [];
  for (const row of rows) {
    const widths = row.numbers
      .flatMap((n) => n.parts.filter((_, i) => n.pattern[i] === 'd'))
      .filter((s) => h(s) <= row.height * 1.25)
      .map(w);
    const digitWidth = typicalDigitWidth(widths, row.height);
    const words: OcrWord[] = [];
    for (const n of row.numbers.slice(0, 6)) {
      const r = await readNumber(labels, line.width, row, n, digitWidth);
      seen.push(toResult(n));
      if (r?.text) words.push({ x0: n.x0, y0: n.y0, x1: n.x1, y1: n.y1, ...r });
    }
    const reading = pickMillivolts(words, cellCount, phase);
    if (reading.values && consistent(reading.values)) {
      const picked = reading.boxes.map(toResult);
      return {
        values: reading.values,
        digitHeight: row.height / k,
        picked,
        others: seen.filter((b) => !picked.some((p) => Math.abs(p.x0 - b.x0) < 1e-3 && Math.abs(p.y0 - b.y0) < 1e-3)),
      };
    }
  }
  return { values: null, digitHeight: rows.length ? rows[0].height / k : 0, picked: [], others: seen };
}

const sizeOf = (source: CanvasImageSource, size?: { width: number; height: number }) => ({
  width: size?.width ?? ((source as HTMLVideoElement).videoWidth || (source as HTMLCanvasElement).width),
  height: size?.height ?? ((source as HTMLVideoElement).videoHeight || (source as HTMLCanvasElement).height),
});

/**
 * Reads the cell millivolts from a camera frame. `region` is the guide box in
 * source pixels; a larger area around it is searched so a drifting or closer
 * hand does not lose the row, and the row nearest the box wins. The threshold
 * comes from the guide box, so a bright bezel around the screen doesn't matter.
 */
export async function scanFrame(
  source: CanvasImageSource,
  region: Area,
  cellCount: CellCount,
  phase: 'air' | 'oxygen',
  sourceSize?: { width: number; height: number },
): Promise<ScanResult> {
  const { width: sw, height: sh } = sizeOf(source, sourceSize);
  const x0 = Math.max(0, region.x - region.width * 0.35);
  const x1 = Math.min(sw, region.x + region.width * 1.35);
  // As far above the box as below it: a row held a little high or low is
  // still read; rows nearest the middle of the box go first.
  const y0 = Math.max(0, region.y - region.height * 1.1);
  const y1 = Math.min(sh, region.y + region.height * 2.1);
  const area = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  // The guide box is read 900 px wide; the margin around it at the same scale.
  const lineWidth = Math.round((900 * area.width) / region.width);
  const centre = region.y + region.height / 2;
  // The way that read last; after two frames in a row without a reading, one
  // frame with another way (in turn), then back.
  const used = misses >= 2 && current === best && VARIANTS.length > 1 ? (explore = nextOther(explore)) : best;
  current = used;
  const v = VARIANTS[used];
  const result = await scanArea(
    source,
    area,
    lineWidth,
    region,
    (rows, k) =>
      rows
        // Small digits are fine (the whole computer in view); rows of
        // decimal numbers like "11.8" go first, then the nearest to the box.
        .filter((r) => r.height >= 10)
        .sort((a, b) => {
          const decimal = (r: Row) => (r.numbers.filter((n) => /d\.d/.test(n.pattern)).length >= cellCount ? 0 : 1);
          const dist = (r: Row) => Math.abs((r.y0 + r.y1) / 2 / k + area.y - centre);
          return decimal(a) - decimal(b) || dist(a) - dist(b);
        })
        .slice(0, 3),
    (b) => ({
      x0: (b.x0 / k(area, lineWidth) + area.x - region.x) / region.width,
      x1: (b.x1 / k(area, lineWidth) + area.x - region.x) / region.width,
      y0: (b.y0 / k(area, lineWidth) + area.y - region.y) / region.height,
      y1: (b.y1 / k(area, lineWidth) + area.y - region.y) / region.height,
    }),
    cellCount,
    phase,
    { ...v, adaptive: v.adaptive && region.height * v.adaptive },
  );
  if (result.values) {
    best = used;
    misses = 0;
  } else if (used === best) misses++;
  else misses = 0;
  return result;
}

/** A way to turn a frame black and white; `adaptive` as a fraction of the guide box height. */
export type ScanVariant = Pick<BinarizeOptions, 'adaptive' | 'inkColour' | 'gamma'>;

/**
 * Screens and cameras differ, so frames are read in one of these ways; the
 * scanner stays with the one that read last, and after no reading twice in
 * a row tries one other (in turn) before going back to it:
 * - only the digits' colour, and only their bright cores: for glowing
 *   digits next to labels in another colour (e.g. green millivolts under a
 *   purple "MILLIVOLTS" label, where the glow joins the 1 and 0 of "10");
 *   first, as it reads real Shearwater screens best;
 * - a local threshold, compared with the surroundings at two scales (glare
 *   or a bright bezel in the box; small and large digits).
 */
let VARIANTS: ScanVariant[] = [{ inkColour: true, gamma: 3 }, { adaptive: 1 }, { adaptive: 1.6 }];
let best = 0;
let explore = 0;
let current = 0;
let misses = 0;
const nextOther = (i: number) => {
  let n = (i + 1) % VARIANTS.length;
  if (n === best) n = (n + 1) % VARIANTS.length;
  return n;
};
/** For testing. */
export const setScanVariants = (v: ScanVariant[]) => {
  VARIANTS = v;
  best = explore = current = misses = 0;
};

const k = (area: Area, lineWidth: number) => lineWidth / area.width;

/**
 * Reads the cell millivolts from a whole photo (no guide box): rows are tried
 * from the bottom up, as millivolts are the bottom line on a Shearwater.
 * Boxes are returned as fractions of the photo.
 */
export async function scanPhoto(
  source: CanvasImageSource,
  size: { width: number; height: number },
  cellCount: CellCount,
  phase: 'air' | 'oxygen',
): Promise<ScanResult> {
  const area = { x: 0, y: 0, width: size.width, height: size.height };
  const lineWidth = 1600;
  const kk = k(area, lineWidth);
  const read = (v: ScanVariant) =>
    scanArea(
      source,
      area,
      lineWidth,
      undefined,
      (rows) => rows.filter((r) => r.height >= 14).sort((a, b) => b.y1 - a.y1).slice(0, 5),
      (b) => ({ x0: b.x0 / kk / size.width, x1: b.x1 / kk / size.width, y0: b.y0 / kk / size.height, y1: b.y1 / kk / size.height }),
      cellCount,
      phase,
      v,
    );
  const plain = await read({});
  // Glowing digits next to labels in another colour: see VARIANTS.
  return plain.values ? plain : read({ inkColour: true, gamma: 3 });
}

/**
 * Steadies live readings per cell: each cell's value is the one read most
 * often over the last frames, and a reading is offered once every cell agrees
 * in at least `need` frames and in most frames that read the row.
 */
export class CellVoter {
  private recent: string[][] = [];
  constructor(
    private need = 3,
    private window = 10,
  ) {}

  add(values: string[] | null) {
    if (!values) return;
    this.recent.push(values);
    if (this.recent.length > this.window) this.recent.shift();
  }

  stable(): string[] | null {
    if (!this.recent.length) return null;
    const cells = this.recent[this.recent.length - 1].length;
    const result: string[] = [];
    for (let c = 0; c < cells; c++) {
      const counts = new Map<string, number>();
      for (const r of this.recent) if (r.length === cells) counts.set(r[c], (counts.get(r[c]) ?? 0) + 1);
      let best = '';
      let n = 0;
      for (const [v, count] of counts) if (count > n) [best, n] = [v, count];
      if (n < this.need || n < this.recent.length * 0.6) return null;
      result.push(best);
    }
    return result;
  }

  reset() {
    this.recent = [];
  }
}

/**
 * Reads the cell millivolts from a chosen photo: by shapes and rows first,
 * then by searching the whole picture for numbers.
 */
export async function readPhotoMillivolts(
  file: Blob,
  cellCount: CellCount,
  phase: 'air' | 'oxygen',
): Promise<{ values: string[] | null; numbers: string[] }> {
  const img = await loadImage(file);
  try {
    const r = await scanPhoto(img.source, img, cellCount, phase);
    if (r.values) return { values: r.values, numbers: r.values };
  } finally {
    img.close();
  }
  const words = await recognizeNumbers(await prepareForOcr(file));
  const reading = pickMillivolts(words, cellCount, phase);
  return { values: reading.values, numbers: reading.numbers };
}
