// Draws a session as a shareable report: one tall image, or A4 pages for a PDF.
// Everything is drawn on a canvas, so any text (accents, emoji) shows as on screen.

import {
  cellIds,
  linearityVerdict,
  parseCellCalibrationValue,
  type CellCalibrationValue,
} from './cellCalibration';
import { STATUS_LABEL, formatDateTime } from './sessionFile';
import { completionFor, formatDuration, linkedCalibrationValue, photoPairSeconds, photosFor, sessionProgress } from './sessions';
import type { ChecklistItemDefinition, ChecklistSession, PhotoRef } from './types';

/** Layout width in CSS pixels; drawn at `SCALE` for sharp text. */
const W = 600;
const PAD = 28;
const SCALE = 2;
/** iPhone Safari refuses canvases above about 16.7 million pixels. */
const MAX_PIXELS = 16_000_000;

const C = {
  text: '#101828',
  muted: '#5d6b82',
  subtle: '#98a2b3',
  line: '#e4e7ec',
  soft: '#f7f8fa',
  accent: '#0d9488',
  accentSoft: '#e3f5f2',
  success: '#12b76a',
  successText: '#067647',
  warning: '#b54708',
  warningSoft: '#fff6e5',
  danger: '#b42318',
  dangerSoft: '#fef0ef',
};

const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`;
const font = (size: number, weight = 400) => `${weight} ${size}px ${FONT}`;

type Op = (ctx: CanvasRenderingContext2D) => void;

/** Collects drawing operations top to bottom and remembers where a page may break. */
class Layout {
  ops: Op[] = [];
  y = 0;
  /** y positions between blocks: good places to start a new PDF page. */
  breaks: number[] = [];
  constructor(private measureCtx: CanvasRenderingContext2D) {}

  measure(text: string, size: number, weight = 400) {
    this.measureCtx.font = font(size, weight);
    return this.measureCtx.measureText(text).width;
  }

  /** Splits text into lines no wider than `width` (long words are cut). */
  wrap(text: string, width: number, size: number, weight = 400): string[] {
    const out: string[] = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (this.measure(next, size, weight) <= width) {
          line = next;
          continue;
        }
        if (line) out.push(line);
        line = word;
        while (this.measure(line, size, weight) > width && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && this.measure(line.slice(0, cut), size, weight) > width) cut--;
          out.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      out.push(line);
    }
    return out;
  }

  /** Wrapped text at the cursor; moves the cursor down. */
  text(text: string, x: number, width: number, size: number, opts: { weight?: number; color?: string; gap?: number } = {}) {
    const { weight = 400, color = C.text, gap = 4 } = opts;
    const lh = Math.round(size * 1.35);
    for (const line of this.wrap(text, width, size, weight)) {
      const y = this.y;
      this.ops.push((ctx) => {
        ctx.font = font(size, weight);
        ctx.fillStyle = color;
        ctx.textBaseline = 'top';
        ctx.fillText(line, x, y + (lh - size) / 2);
      });
      this.y += lh;
    }
    this.y += gap;
  }

  draw(op: Op) {
    this.ops.push(op);
  }

  pageBreak() {
    this.breaks.push(this.y);
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function pill(l: Layout, text: string, x: number, y: number, fg: string, bg: string, size = 11): number {
  const w = l.measure(text, size, 700) + 16;
  l.draw((ctx) => {
    ctx.fillStyle = bg;
    roundRect(ctx, x, y, w, size + 10, (size + 10) / 2);
    ctx.fill();
    ctx.font = font(size, 700);
    ctx.fillStyle = fg;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 8, y + (size + 10) / 2 + 0.5);
  });
  return w;
}

function checkMark(l: Layout, x: number, y: number, done: boolean) {
  l.draw((ctx) => {
    ctx.beginPath();
    ctx.arc(x + 11, y + 11, 11, 0, Math.PI * 2);
    if (done) {
      ctx.fillStyle = C.success;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 6.5, y + 11.5);
      ctx.lineTo(x + 9.5, y + 14.5);
      ctx.lineTo(x + 15.5, y + 8);
      ctx.stroke();
    } else {
      ctx.strokeStyle = C.subtle;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  });
}

/** A small table; the first column is left-aligned, the others right-aligned. */
function table(l: Layout, x: number, width: number, head: string[], rows: { cells: string[]; warn?: boolean }[]) {
  const rowH = 24;
  const top = l.y;
  const cols = head.length;
  const first = Math.min(70, width / cols);
  const rest = (width - first) / (cols - 1);
  const colX = (i: number) => (i === 0 ? x + 10 : x + first + rest * i - 10);
  const all = [{ cells: head, head: true }, ...rows.map((r) => ({ ...r, head: false }))];
  l.draw((ctx) => {
    ctx.fillStyle = C.soft;
    roundRect(ctx, x, top, width, rowH * all.length, 8);
    ctx.fill();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    ctx.stroke();
    all.forEach((r, ri) => {
      const y = top + ri * rowH;
      if (ri > 0) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + width, y);
        ctx.stroke();
      }
      r.cells.forEach((c, i) => {
        ctx.font = font(r.head ? 11 : 13, r.head || i === 0 ? 700 : 500);
        ctx.fillStyle = r.head ? C.muted : 'warn' in r && r.warn && i === cols - 1 ? C.warning : C.text;
        ctx.textBaseline = 'middle';
        ctx.textAlign = i === 0 ? 'left' : 'right';
        ctx.fillText(c, colX(i), y + rowH / 2 + 0.5);
      });
    });
    ctx.textAlign = 'left';
  });
  l.y += rowH * all.length + 8;
}

const mv = (n: number | null) => (n === null ? '–' : n.toFixed(2));

function calibrationRows(value: CellCalibrationValue, cellCount: number) {
  const phases = (['air', 'oxygen'] as const).filter((p) => value[p]);
  return {
    head: ['Cell', ...phases.map((p) => (p === 'air' ? 'Air (mV)' : 'Oxygen (mV)'))],
    rows: cellIds(cellCount).map((id) => ({ cells: [id.toUpperCase(), ...phases.map((p) => value[p]?.[id] || '–')] })),
  };
}

const ROLE_TEXT: Record<PhotoRef['role'], string> = { screen: 'Screen', before: 'Before', after: 'After' };

/** Loaded photos, by Drive file id (missing when a photo could not be loaded). */
export type ReportPhotos = Map<string, ImageBitmap>;

function itemBlock(l: Layout, session: ChecklistSession, item: ChecklistItemDefinition, index: number, photos: ReportPhotos) {
  const completion = completionFor(session, item.id);
  const x = PAD + 34;
  const width = W - x - PAD;
  const top = l.y;
  checkMark(l, PAD, top + 1, Boolean(completion));

  // Title, with the time it was confirmed on the right.
  const time = completion ? formatDateTime(completion.completedAt, true).slice(11) : 'Not confirmed';
  const timeW = l.measure(time, 12, 500);
  l.text(`${index + 1}. ${item.title}`, x, width - timeW - 12, 15, { weight: 650, gap: 2 });
  l.draw((ctx) => {
    ctx.font = font(12, 500);
    ctx.fillStyle = completion ? C.muted : C.warning;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'right';
    ctx.fillText(time, W - PAD, top + 3);
    ctx.textAlign = 'left';
  });
  if (item.criticality === 'critical') {
    pill(l, 'CRITICAL', x, l.y, C.danger, C.dangerSoft, 10);
    l.y += 26;
  }
  if (item.detail) l.text(item.detail, x, width, 12.5, { color: C.muted });

  if (item.cellCalibration?.enabled) {
    const value = parseCellCalibrationValue(completion?.value ?? null);
    if (value) {
      const t = calibrationRows(value, item.cellCalibration.cellCount);
      l.y += 2;
      table(l, x, Math.min(width, 320), t.head, t.rows);
    }
  } else if (item.linearityCheck?.enabled) {
    const { verdict, results } = linearityVerdict(
      linkedCalibrationValue(session, item),
      item.linearityCheck.cellCount,
      session.cellDeviationThreshold,
    );
    const [label, fg, bg] =
      verdict === 'approved'
        ? [`Linearity approved (±${session.cellDeviationThreshold}%)`, C.successText, C.accentSoft]
        : verdict === 'warning'
          ? [`Linearity warning: review cell deviation (±${session.cellDeviationThreshold}%)`, C.warning, C.warningSoft]
          : ['Linearity incomplete: air and oxygen millivolts missing', C.muted, C.soft];
    l.y += 2;
    pill(l, label, x, l.y, fg, bg, 11.5);
    l.y += 30;
    table(
      l,
      x,
      width,
      ['Cell', 'Air mV', 'Air ÷ 0.21', 'Oxygen mV', '%'],
      results.map((r) => ({
        cells: [r.cellId.toUpperCase(), mv(r.airVoltage), mv(r.theoreticalValue), mv(r.oxygenVoltage), r.percentage === null ? '–' : `${r.percentage.toFixed(1)}%`],
        warn: r.state === 'warning',
      })),
    );
  } else if (completion?.value) {
    const label = item.input?.label ?? 'Value';
    l.text(`${label}: ${completion.value}${item.input?.unit ? ` ${item.input.unit}` : ''}`, x, width, 13.5, { weight: 600 });
  }

  if (completion?.notes) {
    const lines = l.wrap(completion.notes, width - 20, 12.5);
    const h = lines.length * 17 + 12;
    const y = l.y;
    l.draw((ctx) => {
      ctx.fillStyle = C.soft;
      roundRect(ctx, x, y, width, h, 8);
      ctx.fill();
      ctx.fillStyle = C.accent;
      ctx.fillRect(x, y + 6, 3, h - 12);
    });
    l.y += 6;
    for (const line of lines) {
      const ly = l.y;
      l.draw((ctx) => {
        ctx.font = font(12.5, 400);
        ctx.fillStyle = C.text;
        ctx.textBaseline = 'top';
        ctx.fillText(line, x + 12, ly + 1);
      });
      l.y += 17;
    }
    l.y += 12;
  }

  const refs = photosFor(session, item.id);
  if (refs.length) {
    const size = 120;
    const gap = 10;
    const perRow = Math.max(1, Math.floor((width + gap) / (size + gap)));
    refs.forEach((p, i) => {
      const px = x + (i % perRow) * (size + gap);
      const py = l.y + Math.floor(i / perRow) * (size + 28);
      const img = photos.get(p.fileId);
      const caption = `${ROLE_TEXT[p.role]}${p.phase ? ` (${p.phase})` : ''} ${formatDateTime(p.takenAt, true).slice(11)}`;
      l.draw((ctx) => {
        ctx.save();
        roundRect(ctx, px, py, size, size, 8);
        ctx.fillStyle = C.soft;
        ctx.fill();
        ctx.clip();
        if (img) {
          // Cover the square.
          const s = Math.max(size / img.width, size / img.height);
          ctx.drawImage(img, px + (size - img.width * s) / 2, py + (size - img.height * s) / 2, img.width * s, img.height * s);
        } else {
          ctx.font = font(11, 500);
          ctx.fillStyle = C.subtle;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Photo unavailable', px + size / 2, py + size / 2);
          ctx.textAlign = 'left';
        }
        ctx.restore();
        ctx.font = font(11, 500);
        ctx.fillStyle = C.muted;
        ctx.textBaseline = 'top';
        ctx.fillText(caption, px, py + size + 5, size);
      });
    });
    l.y += Math.ceil(refs.length / perRow) * (size + 28);
    const gapSeconds = photoPairSeconds(refs);
    if (gapSeconds !== null) l.text(`Time between before and after: ${formatDuration(gapSeconds)}`, x, width, 12, { color: C.muted });
  }

  l.y = Math.max(l.y, top + 26) + 10;
  const sep = l.y;
  l.draw((ctx) => {
    ctx.fillStyle = C.line;
    ctx.fillRect(PAD, sep, W - PAD * 2, 1);
  });
  l.y += 14;
}

function layoutReport(session: ChecklistSession, photos: ReportPhotos, measureCtx: CanvasRenderingContext2D): Layout {
  const l = new Layout(measureCtx);
  const width = W - PAD * 2;
  l.y = PAD;

  // Header band.
  l.draw((ctx) => {
    ctx.fillStyle = C.accent;
    ctx.fillRect(0, 0, W, 6);
  });
  l.text('CCR PRE-DIVE CHECKLIST', PAD, width, 11, { weight: 700, color: C.accent, gap: 6 });
  l.text(session.checklistName, PAD, width, 24, { weight: 750, gap: 4 });
  if (session.rebreather && session.rebreather !== session.checklistName) l.text(session.rebreather, PAD, width, 14, { color: C.muted });

  const { completed, total } = sessionProgress(session);
  const status = STATUS_LABEL[session.status];
  const [fg, bg] =
    session.status === 'completed' ? [C.successText, C.accentSoft] : session.status === 'abandoned' ? [C.danger, C.dangerSoft] : [C.warning, C.warningSoft];
  const py = l.y + 4;
  const pw = pill(l, status, PAD, py, fg, bg, 11);
  const progress = `${completed} of ${total} checks`;
  l.draw((ctx) => {
    ctx.font = font(13, 600);
    ctx.fillStyle = C.text;
    ctx.textBaseline = 'middle';
    ctx.fillText(progress, PAD + pw + 10, py + 11);
  });
  l.y = py + 34;

  // Facts in two columns.
  const facts: [string, string][] = [
    ['Diver', session.diver || '–'],
    ['Mode', session.mode === 'guided' ? 'Guided' : 'Regular'],
    ['Started', formatDateTime(session.startedAt)],
    [session.status === 'abandoned' ? 'Stopped' : 'Completed', session.completedAt ? formatDateTime(session.completedAt) : '–'],
  ];
  const colW = width / 2;
  for (let i = 0; i < facts.length; i += 2) {
    const y = l.y;
    facts.slice(i, i + 2).forEach(([k, v], j) => {
      l.draw((ctx) => {
        ctx.textBaseline = 'top';
        ctx.font = font(11, 600);
        ctx.fillStyle = C.subtle;
        ctx.fillText(k.toUpperCase(), PAD + j * colW, y);
        ctx.font = font(14, 500);
        ctx.fillStyle = C.text;
        ctx.fillText(v, PAD + j * colW, y + 15, colW - 10);
      });
    });
    l.y += 42;
  }
  l.y += 6;
  const sep = l.y;
  l.draw((ctx) => {
    ctx.fillStyle = C.text;
    ctx.fillRect(PAD, sep, W - PAD * 2, 1.5);
  });
  l.y += 18;

  session.checklist.items.forEach((item, i) => {
    // No break after the last check: the closing line stays with it.
    if (i > 0) l.pageBreak();
    itemBlock(l, session, item, i, photos);
  });

  l.text(
    `Made with CCR Checklist on ${formatDateTime(new Date().toISOString())}. A checklist is an aid; the diver remains responsible for checking the rebreather.`,
    PAD,
    width,
    11,
    { color: C.subtle },
  );
  l.y += PAD - 10;
  return l;
}

/** Downloads the session's photos for the report; photos that fail are left out. */
export async function loadReportPhotos(session: ChecklistSession, load: (fileId: string) => Promise<Blob>): Promise<ReportPhotos> {
  const out: ReportPhotos = new Map();
  const refs = Object.values(session.photos ?? {}).flat();
  await Promise.all(
    refs.map(async (p) => {
      try {
        const blob = await load(p.fileId);
        // Small copies: the report shows them at 120 px.
        out.set(p.fileId, await createImageBitmap(blob, { resizeWidth: 360, resizeQuality: 'high' }).catch(() => createImageBitmap(blob)));
      } catch {
        /* shown as "Photo unavailable" */
      }
    }),
  );
  return out;
}

/** The whole report as one tall canvas, plus the y positions (in canvas pixels) where pages may break. */
export function renderReport(session: ChecklistSession, photos: ReportPhotos): { canvas: HTMLCanvasElement; breaks: number[]; scale: number } {
  const canvas = document.createElement('canvas');
  const l = layoutReport(session, photos, canvas.getContext('2d')!);
  const height = Math.ceil(l.y);
  const scale = Math.min(SCALE, Math.sqrt(MAX_PIXELS / (W * height)));
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, height);
  for (const op of l.ops) {
    ctx.save();
    op(ctx);
    ctx.restore();
  }
  return { canvas, breaks: l.breaks.map((b) => b * scale), scale };
}

/**
 * Cuts the report into A4 pages, breaking between checks where possible,
 * with a small page number at the bottom.
 */
export function paginate(report: { canvas: HTMLCanvasElement; breaks: number[]; scale: number }): HTMLCanvasElement[] {
  const { canvas, breaks, scale } = report;
  const pageW = canvas.width;
  const pageH = Math.round((pageW * 297) / 210);
  const margin = Math.round(PAD * scale);
  const footer = Math.round(24 * scale);
  const room = pageH - margin - footer;
  const cuts: [number, number][] = [];
  let start = 0;
  while (start < canvas.height - 1) {
    const limit = start + room;
    if (limit >= canvas.height) {
      cuts.push([start, canvas.height]);
      break;
    }
    // The last break that fits, unless that leaves the page nearly empty.
    const fit = breaks.filter((b) => b > start + room * 0.35 && b <= limit);
    const end = fit.length ? fit[fit.length - 1] : limit;
    cuts.push([start, end]);
    start = end;
  }
  return cuts.map(([a, b], i) => {
    const page = document.createElement('canvas');
    page.width = pageW;
    page.height = pageH;
    const ctx = page.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, pageW, pageH);
    // The first page keeps its own top margin (it is part of the report).
    const top = i === 0 ? 0 : margin;
    ctx.drawImage(canvas, 0, a, pageW, b - a, 0, top, pageW, b - a);
    ctx.font = font(10 * scale, 500);
    ctx.fillStyle = C.subtle;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Page ${i + 1} of ${cuts.length}`, pageW - margin, pageH - 10 * scale);
    return page;
  });
}
