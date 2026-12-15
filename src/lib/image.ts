/** Loads an image file into something drawable, respecting the photo's orientation. */
export async function loadImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close(): void }> {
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

const pool = new Map<string, { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }>();

/**
 * A canvas kept for reuse under `key`. Live scanning draws many images a
 * second; Safari on iPhone caps the total memory of all canvases and frees
 * old ones late, so new canvases per frame soon stop working there.
 */
export function pooledCanvas(key: string, width: number, height: number) {
  let entry = pool.get(key);
  if (!entry) {
    entry = canvasFor(1, 1);
    pool.set(key, entry);
  }
  const { canvas, ctx } = entry;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  } else {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
  }
  return entry;
}

/**
 * Encodes a canvas as PNG. Fails (instead of never finishing) when the
 * browser can't, e.g. when Safari is out of canvas memory.
 */
export function canvasToPng(canvas: HTMLCanvasElement, timeoutMs = 3000): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The browser did not encode the image in time.')), timeoutMs);
    canvas.toBlob((b) => {
      clearTimeout(timer);
      if (b) resolve(b);
      else reject(new Error(`The browser could not encode a ${canvas.width}×${canvas.height} image (out of canvas memory?).`));
    }, 'image/png');
  });
}

/** Encodes a canvas; fails when the browser returns nothing (e.g. out of memory). */
export function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image.'))), type, quality),
  );
}

/** Shrinks a camera photo to a sensible size for storage (JPEG, longest side `maxSize`). */
export async function compressImage(file: Blob, maxSize = 1600, quality = 0.82): Promise<Blob> {
  const img = await loadImage(file);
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
export interface BinarizeOptions {
  /** Part of `region` (source pixels) that decides the threshold, e.g. the screen inside the guide box. */
  focus?: { x: number; y: number; width: number; height: number };
  /** Reuse the canvas kept under this key (see `pooledCanvas`). */
  poolKey?: string;
  /**
   * Compare each pixel with its surroundings (this many output pixels around
   * it) instead of using one threshold, so a bright bezel or glare in view
   * doesn't hide the digits. Should be about twice the digit height.
   */
  adaptive?: number;
  /**
   * Lit digits on a dark screen: score pixels by how close they are to the
   * digits' colour (the brightest colour in `focus`), so labels and other
   * lines in another colour (purple labels, red PPO2) drop out.
   */
  inkColour?: boolean;
  /**
   * Above 1 keeps only the brightest cores of glowing digits, so a glow
   * doesn't join neighbouring digits (e.g. the 1 and 0 of "10").
   */
  gamma?: number;
}

export function binarize(
  source: CanvasImageSource,
  region: { x: number; y: number; width: number; height: number },
  width: number,
  opts: BinarizeOptions = {},
): HTMLCanvasElement {
  const { focus, poolKey, adaptive } = opts;
  const scale = width / region.width;
  const height = Math.max(1, Math.round(region.height * scale));
  const { canvas, ctx } = poolKey ? pooledCanvas(poolKey, width, height) : canvasFor(width, height);
  ctx.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  const gray = new Float32Array(px.length / 4);
  // The brightest channel keeps green/yellow/red/white text bright.
  for (let i = 0, j = 0; i < px.length; i += 4, j++) gray[j] = Math.max(px[i], px[i + 1], px[i + 2]);

  const fx0 = focus ? Math.max(0, Math.round((focus.x - region.x) * scale)) : 0;
  const fy0 = focus ? Math.max(0, Math.round((focus.y - region.y) * scale)) : 0;
  const fx1 = focus ? Math.min(canvas.width, Math.round((focus.x + focus.width - region.x) * scale)) : canvas.width;
  const fy1 = focus ? Math.min(canvas.height, Math.round((focus.y + focus.height - region.y) * scale)) : canvas.height;
  if (opts.inkColour) toInkScore(px, gray, canvas.width, [fx0, fy0, fx1, fy1]);
  if (opts.gamma && opts.gamma !== 1) {
    for (let j = 0; j < gray.length; j++) gray[j] = 255 * Math.pow(gray[j] / 255, opts.gamma);
  }
  const sample = new Float32Array(Math.max(1, (fx1 - fx0) * (fy1 - fy0)));
  let n = 0;
  let sum = 0;
  let min = 255;
  let max = 0;
  for (let y = fy0; y < fy1; y++) {
    for (let x = fx0; x < fx1; x++) {
      const v = gray[y * canvas.width + x];
      sample[n++] = v;
      sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const invert = sum / Math.max(1, n) < 128;
  const range = Math.max(1, max - min);
  const norm = (v: number) => {
    const t = Math.min(255, Math.max(0, ((v - min) * 255) / range));
    return invert ? 255 - t : t;
  };
  if (adaptive) {
    adaptiveThreshold(gray, canvas.width, canvas.height, Math.max(4, Math.round(adaptive)), invert);
    for (let i = 0, j = 0; i < px.length; i += 4, j++) px[i] = px[i + 1] = px[i + 2] = gray[j];
    ctx.putImageData(data, 0, 0);
    return canvas;
  }
  for (let j = 0; j < n; j++) sample[j] = norm(sample[j]);
  const threshold = otsuThreshold(sample.subarray(0, n));
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    px[i] = px[i + 1] = px[i + 2] = norm(gray[j]) > threshold ? 255 : 0;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

/**
 * In place: replaces `gray` with how much of each pixel is in the colour of
 * the brightest pixels of the focus box (the lit digits), minus a penalty for
 * any other colour. Only for light-on-dark screens; otherwise `gray` is kept.
 */
function toInkScore(px: Uint8ClampedArray, gray: Float32Array, width: number, [x0, y0, x1, y1]: number[]) {
  const hist = new Uint32Array(256);
  let n = 0;
  let sum = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const v = gray[y * width + x];
      hist[Math.round(v)]++;
      sum += v;
      n++;
    }
  }
  if (!n || sum / n >= 128) return; // dark digits on a light screen
  // The brightest 3%: the digits' colour.
  let cut = 255;
  for (let seen = 0; cut > 0 && (seen += hist[cut]) < n * 0.03; cut--);
  let r = 0;
  let g = 0;
  let b = 0;
  let k = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const j = y * width + x;
      if (gray[j] < cut) continue;
      r += px[j * 4];
      g += px[j * 4 + 1];
      b += px[j * 4 + 2];
      k++;
    }
  }
  const len = Math.hypot(r, g, b);
  if (!k || !len) return;
  const [ur, ug, ub] = [r / len, g / len, b / len];
  // A pixel of exactly the ink colour keeps its brightest channel.
  const norm = Math.max(ur, ug, ub);
  for (let j = 0; j < gray.length; j++) {
    const pr = px[j * 4];
    const pg = px[j * 4 + 1];
    const pb = px[j * 4 + 2];
    const along = pr * ur + pg * ug + pb * ub;
    const off = Math.sqrt(Math.max(0, pr * pr + pg * pg + pb * pb - along * along));
    gray[j] = Math.min(255, Math.max(0, (along - 0.7 * off) * norm));
  }
}

/**
 * In place: 0 (ink) where a pixel stands out from the mean of the
 * (2r+1)² pixels around it, else 255. `invert`: ink is brighter than its
 * surroundings (lit digits on a dark screen).
 */
function adaptiveThreshold(gray: Float32Array, w: number, h: number, r: number, invert: boolean) {
  const W = w + 1;
  const sum = new Float64Array(W * (h + 1));
  const sq = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0;
    let rq = 0;
    for (let x = 0; x < w; x++) {
      const v = gray[y * w + x];
      rs += v;
      rq += v * v;
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + rs;
      sq[(y + 1) * W + x + 1] = sq[y * W + x + 1] + rq;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const n = (y1 - y0) * (x1 - x0);
      const s = sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0];
      const q = sq[y1 * W + x1] - sq[y0 * W + x1] - sq[y1 * W + x0] + sq[y0 * W + x0];
      const mean = s / n;
      const sd = Math.sqrt(Math.max(0, q / n - mean * mean));
      const d = invert ? gray[y * w + x] - mean : mean - gray[y * w + x];
      // Far enough from the surroundings, both in absolute terms and
      // compared with how much they vary.
      gray[y * w + x] = d > Math.max(24, sd * 0.4) ? 0 : 255;
    }
  }
}

/** Prepares a whole photo for text recognition (see `binarize`). */
export async function prepareForOcr(file: Blob, width = 2000): Promise<HTMLCanvasElement> {
  const img = await loadImage(file);
  try {
    return binarize(img.source, { x: 0, y: 0, width: img.width, height: img.height }, width);
  } finally {
    img.close();
  }
}

/** Encodes a canvas (e.g. a camera frame) as a JPEG for storage. */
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
