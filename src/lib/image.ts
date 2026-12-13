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
 * Prepares a photo of a dive computer screen for text recognition: bright
 * (often coloured) digits on a dark screen become black digits on white.
 */
export async function prepareForOcr(file: Blob, width = 2000): Promise<HTMLCanvasElement> {
  const img = await load(file);
  try {
    const scale = width / img.width;
    const { canvas, ctx } = canvasFor(width, Math.round(img.height * scale));
    ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = data.data;
    const gray = new Float32Array(px.length / 4);
    let sum = 0;
    let min = 255;
    let max = 0;
    for (let i = 0, j = 0; i < px.length; i += 4, j++) {
      // The brightest channel keeps green/yellow/red text bright.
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
  } finally {
    img.close();
  }
}
