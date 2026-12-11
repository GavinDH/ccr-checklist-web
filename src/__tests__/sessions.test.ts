import { describe, expect, it } from 'vitest';
import { DEFAULT_CHECKLISTS } from '../lib/checklists';
import {
  parseSession,
  serializeSession,
  sessionFileName,
  sessionMetadata,
  summaryFromMetadata,
} from '../lib/sessionFile';
import { abandonSession, completeItem, currentItem, linkedCalibrationValue, newSession, sessionProgress } from '../lib/sessions';

const checklist = DEFAULT_CHECKLISTS[0];
const start = () =>
  newSession({ checklist, mode: 'guided', diver: 'Alex', cellDeviationThreshold: 5, now: new Date(2026, 11, 11, 14, 30) });

describe('sessions', () => {
  it('walks through the checklist and completes automatically', () => {
    let s = start();
    expect(s.status).toBe('ongoing');
    expect(currentItem(s)?.id).toBe('turn-on-computer-air-millivolts');
    for (const item of checklist.items) s = completeItem(s, item.id, null, null);
    expect(s.status).toBe('completed');
    expect(s.completedAt).not.toBeNull();
    expect(sessionProgress(s)).toMatchObject({ completed: 12, total: 12, percentage: 100 });
    expect(currentItem(s)).toBeNull();
    expect(() => completeItem(s, 'positive-check', null, null)).toThrow();
  });

  it('cannot abandon a completed session', () => {
    let s = start();
    for (const item of checklist.items) s = completeItem(s, item.id, null, null);
    expect(abandonSession(s).status).toBe('completed');
    expect(abandonSession(start()).status).toBe('abandoned');
  });

  it('links the air and oxygen millivolts to the linearity step', () => {
    let s = start();
    s = completeItem(s, 'turn-on-computer-air-millivolts', JSON.stringify({ air: { c1: '10', c2: '10', c3: '10' } }), null);
    s = completeItem(s, 'oxygen-flush-high-millivolts', JSON.stringify({ oxygen: { c1: '47', c2: '48', c3: '40' } }), 'cell 3 slow');
    const linearity = checklist.items.find((i) => i.id === 'verify-cell-linearity')!;
    expect(linkedCalibrationValue(s, linearity)).toEqual({
      air: { c1: '10', c2: '10', c3: '10' },
      oxygen: { c1: '47', c2: '48', c3: '40' },
    });
  });

  it('writes a readable markdown file that round-trips', () => {
    let s = start();
    s = completeItem(s, 'turn-on-computer-air-millivolts', JSON.stringify({ air: { c1: '10', c2: '10', c3: '10' } }), null);
    s = completeItem(s, 'oxygen-flush-high-millivolts', JSON.stringify({ oxygen: { c1: '47', c2: '48', c3: '40' } }), 'cell 3 slow');
    s = { ...s, id: 'file1' };
    const md = serializeSession(s);
    expect(sessionFileName(s)).toBe('2026-12-11 1430 - Kiss Sidewinder Protec - ONGOING.md');
    expect(md).toContain('# Kiss Sidewinder Protec');
    expect(md).toContain('| Status | 🟡 ONGOING |');
    expect(md).toContain('| Diver | Alex |');
    expect(md).toContain('### 1. [x] ✅ Turn on computer, note millivolts *(critical)*');
    expect(md).toContain('| C1 | 10 |');
    expect(md).toContain('> 📝 cell 3 slow');
    expect(md).toContain('**Linearity (±5%):** ⚠️ Warning: review cell deviation');
    expect(md).toMatch(/\| C3 \| 10\.00 \| 47\.62 \| 40\.00 \| 84\.0% ⚠️ \|/);
    expect(md).toContain('### 2. [ ] ⬜ Check voltage');
    expect(parseSession(md, 'other')).toEqual({ ...s, id: 'other' });
  });

  it('keeps Drive metadata within limits and derives summaries', () => {
    const s = { ...start(), checklistName: '✅'.repeat(80) };
    const props = sessionMetadata(s);
    for (const [k, v] of Object.entries(props)) expect(new TextEncoder().encode(k + v).length).toBeLessThanOrEqual(124);
    expect(summaryFromMetadata('id', sessionFileName(s), props)).toMatchObject({ status: 'ongoing', diver: 'Alex', mode: 'guided' });
    expect(summaryFromMetadata('id', '2026-01-02 0905 - Hand made - COMPLETED.md', undefined)).toMatchObject({
      checklistName: 'Hand made',
      status: 'completed',
    });
  });
});
