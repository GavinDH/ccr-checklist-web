import { describe, expect, it } from 'vitest';
import { jpegPagesToPdf } from '../lib/pdf';

const fakeJpeg = (n: number) => new Uint8Array([0xff, 0xd8, ...Array.from({ length: n }, (_, i) => i % 251), 0xff, 0xd9]);

async function text(blob: Blob): Promise<string> {
  return new TextDecoder('latin1').decode(new Uint8Array(await blob.arrayBuffer()));
}

describe('jpegPagesToPdf', () => {
  it('writes one A4 page per image with a valid cross-reference table', async () => {
    const pdf = jpegPagesToPdf(
      [
        { jpeg: fakeJpeg(300), width: 1200, height: 1697 },
        { jpeg: fakeJpeg(500), width: 1200, height: 1697 },
      ],
      'Kiss Sidewinder – 2026',
    );
    expect(pdf.type).toBe('application/pdf');
    const s = await text(pdf);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toContain('/Count 2');
    expect(s.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g)).toHaveLength(2);
    expect(s).toContain('/Filter /DCTDecode /Length 304');
    // Non-ASCII titles are written as UTF-16.
    expect(s).toContain('/Title <FEFF');

    // Every xref entry points at its object, and startxref at the table.
    const startxref = Number(s.match(/startxref\n(\d+)/)![1]);
    expect(s.slice(startxref, startxref + 4)).toBe('xref');
    const entries = s.slice(startxref).split('\n').slice(3).filter((l) => / n $/.test(l));
    entries.forEach((line, i) => {
      const offset = Number(line.slice(0, 10));
      expect(s.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    expect(entries).toHaveLength(3 + 2 * 3);
  });
});
