/** Loads an image file into something drawable, respecting the photo's orientation. */
async function load(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close(): void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      /* fall back to <img> (older Safari) */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
}

function canvasFor(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot process images.');
  return { canvas, ctx };
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), type, quality),
  );
}

/** Shrinks a camera photo to a sensible size for Drive (JPEG, longest side `maxSize`). */
export async function compressImage(file: Blob, maxSize = 1600, quality = 0.82): Promise<Blob> {
  const img = await load(file);
  try {
    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const { canvas, ctx } = canvasFor(Math.round(img.width * scale), Math.round(img.height * scale));
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    return await toBlob(canvas, 'image/jpeg', quality);
  } finally {
    img.close();
  }
}

/** Otsu's method: the grey level that best separates text from background. */
function otsuThreshold(values: Float32Array): number {
  const hist = new Array<number>(256).fill(0);
  for (const v of values) hist[Math.round(v)]++;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = values.length - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const between = wB * wF * (sumB / wB - (sumAll - sumB) / wF) ** 2;
    if (between > best) {
      best = between;
      threshold = i;
    }
  }
  return threshold;
}

/**
 * Turns part of an image into black text on white for text recognition:
 * bright (often coloured) digits on a dark screen become black on white.
 * `region` is in source pixels; the result is `width` pixels wide.
 */
export function binarize(
  source: CanvasImageSource,
  region: { x: number; y: number; width: number; height: number },
  width: number,
): HTMLCanvasElement {
  const scale = width / region.width;
  const { canvas, ctx } = canvasFor(width, Math.max(1, Math.round(region.height * scale)));
  ctx.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  const gray = new Float32Array(px.length / 4);
  let sum = 0;
  let min = 255;
  let max = 0;
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    // The brightest channel keeps green/yellow/red/white text bright.
    const v = Math.max(px[i], px[i + 1], px[i + 2]);
    gray[j] = v;
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const invert = sum / gray.length < 128;
  const range = Math.max(1, max - min);
  for (let j = 0; j < gray.length; j++) {
    const v = ((gray[j] - min) * 255) / range;
    gray[j] = invert ? 255 - v : v;
  }
  const threshold = otsuThreshold(gray);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    px[i] = px[i + 1] = px[i + 2] = gray[j] > threshold ? 255 : 0;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

/** Prepares a whole photo for text recognition (see `binarize`). */
export async function prepareForOcr(file: Blob, width = 2000): Promise<HTMLCanvasElement> {
  const img = await load(file);
  try {
    return binarize(img.source, { x: 0, y: 0, width: img.width, height: img.height }, width);
  } finally {
    img.close();
  }
}

/** Encodes a canvas (e.g. a camera frame) as a JPEG for Drive. */
export function canvasToJpeg(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  return toBlob(canvas, 'image/jpeg', quality);
}

/** Copies a video frame (or any image) into a canvas, longest side at most `maxSize`. */
export function snapshot(source: CanvasImageSource, width: number, height: number, maxSize = 1600): HTMLCanvasElement {
  const scale = Math.min(1, maxSize / Math.max(width, height));
  const { canvas, ctx } = canvasFor(Math.round(width * scale), Math.round(height * scale));
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export interface Group {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Finds the separate numbers on one line of black-on-white text: the tallest
 * band of text rows (the digits, not label fragments at the edges), split
 * into clusters of ink at gaps wider than the spacing between characters.
 * `ink[y * width + x]` is 1 for black.
 */
export function glyphGroups(ink: Uint8Array, width: number, height: number): Group[] {
  // Text bands: runs of rows with a fair amount of ink. Label fragments
  // at the edges of the box form their own, shorter bands.
  const rowInk = new Array<number>(height).fill(0);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rowInk[y] += ink[y * width + x];
  const minRow = Math.max(2, Math.max(...rowInk) * 0.08);
  const bands: { y0: number; y1: number }[] = [];
  for (let y = 0; y < height; y++) {
    if (rowInk[y] < minRow) continue;
    const last = bands[bands.length - 1];
    if (last && y - last.y1 <= 1) last.y1 = y;
    else bands.push({ y0: y, y1: y });
  }
  if (!bands.length) return [];
  const band = bands.reduce((a, b) => (b.y1 - b.y0 > a.y1 - a.y0 ? b : a));
  const bandHeight = band.y1 - band.y0 + 1;
  if (bandHeight < 8) return [];

  // Ink columns within the band, then split where the gap is clearly wider
  // than the spacing between characters of one number. Only the lower part
  // of the band counts: digits and decimal points fill it, while fragments of
  // a label just above the numbers only touch the top.
  const colInk = new Array<number>(width).fill(0);
  for (let y = band.y0 + Math.floor(bandHeight * 0.3); y <= band.y1; y++) for (let x = 0; x < width; x++) colInk[x] += ink[y * width + x];
  const pieces: { x0: number; x1: number }[] = [];
  for (let x = 0; x < width; x++) {
    if (!colInk[x]) continue;
    const last = pieces[pieces.length - 1];
    if (last && x - last.x1 <= 1) last.x1 = x;
    else pieces.push({ x0: x, x1: x });
  }
  // Ink touching the left or right edge is the bezel or a cut-off number.
  while (pieces.length && pieces[0].x0 === 0) pieces.shift();
  while (pieces.length && pieces[pieces.length - 1].x1 === width - 1) pieces.pop();
  if (!pieces.length) return [];
  const gaps = pieces.slice(1).map((p, i) => p.x0 - pieces[i].x1);
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const typical = sortedGaps[Math.floor((sortedGaps.length - 1) / 3)] ?? 0;
  const splitAt = Math.max(bandHeight * 0.2, typical * 2.2);
  const runs: { x0: number; x1: number }[] = [];
  pieces.forEach((p, i) => {
    if (i > 0 && gaps[i - 1] <= splitAt) runs[runs.length - 1].x1 = p.x1;
    else runs.push({ ...p });
  });
  const groups: Group[] = [];
  for (const run of runs) {
    let mass = 0;
    let y0 = band.y1;
    let y1 = band.y0;
    for (let y = band.y0; y <= band.y1; y++) {
      for (let x = run.x0; x <= run.x1; x++) {
        if (!ink[y * width + x]) continue;
        mass++;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    // Specks and short marks are not digits.
    if (y1 - y0 + 1 < bandHeight * 0.5 || mass < bandHeight * bandHeight * 0.03) continue;
    groups.push({ x0: run.x0, y0, x1: run.x1, y1 });
  }
  return groups;
}

/**
 * Cuts the numbers found on a black-on-white line (see `glyphGroups`) into
 * separate canvases with a white margin, so each can be read on its own.
 */
export function splitNumbers(line: HTMLCanvasElement): { group: Group; canvas: HTMLCanvasElement }[] {
  const ctx = line.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  const { data } = ctx.getImageData(0, 0, line.width, line.height);
  const ink = new Uint8Array(line.width * line.height);
  for (let i = 0; i < ink.length; i++) ink[i] = data[i * 4] < 128 ? 1 : 0;
  return glyphGroups(ink, line.width, line.height).map((group) => {
    const w = group.x1 - group.x0 + 1;
    const h = group.y1 - group.y0 + 1;
    // Read at a text height the recogniser likes (~100 px).
    const scale = Math.min(3, 100 / h);
    const pad = Math.round(h * scale * 0.4);
    const out = canvasFor(Math.round(w * scale) + pad * 2, Math.round(h * scale) + pad * 2);
    out.ctx.fillStyle = '#fff';
    out.ctx.fillRect(0, 0, out.canvas.width, out.canvas.height);
    out.ctx.drawImage(line, group.x0, group.y0, w, h, pad, pad, Math.round(w * scale), Math.round(h * scale));
    return { group, canvas: out.canvas };
  });
}
