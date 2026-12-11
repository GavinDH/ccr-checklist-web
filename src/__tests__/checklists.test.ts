import { describe, expect, it } from 'vitest';
import { DEFAULT_CHECKLISTS, normalizeChecklist, parseChecklistJson, serializeChecklist, validateInput } from '../lib/checklists';

describe('checklist definitions', () => {
  it('keeps the bundled native checklist intact through a round trip', () => {
    const [kiss] = DEFAULT_CHECKLISTS;
    expect(kiss.items).toHaveLength(12);
    expect(parseChecklistJson(serializeChecklist(kiss), 'x')).toEqual(kiss);
  });

  it('normalises hand-written JSON', () => {
    const c = normalizeChecklist(
      {
        name: 'My Unit',
        items: [
          'Plain string item',
          { title: 'Same', criticality: 'critical', cellCalibration: { cellCount: 4, phase: 'oxygen' } },
          { title: 'Same', linearityCheck: { cellCount: 9 } },
          { title: 'Pressure', input: { type: 'number', unit: 'bar' } },
        ],
      },
      'my-file',
    );
    expect(c.id).toBe('my-file');
    expect(c.version).toBe('1');
    expect(c.items.map((i) => i.id)).toEqual(['plain-string-item', 'same', 'same-3', 'pressure']);
    expect(c.items[1]).toMatchObject({
      criticality: 'critical',
      cellCalibration: { enabled: true, cellCount: 4, phase: 'oxygen', groupId: 'cells' },
    });
    expect(c.items[2].linearityCheck?.cellCount).toBe(3);
    expect(c.items[3].input).toEqual({ type: 'number', unit: 'bar' });
    expect(c.items[0].notesEnabled).toBe(true);
  });

  it('gives readable errors for broken files', () => {
    expect(() => parseChecklistJson('{', 'x')).toThrow(/Invalid JSON/);
    expect(() => parseChecklistJson('{"name":"x"}', 'x')).toThrow(/items/);
  });

  it('validates input values as non-blocking warnings', () => {
    const input = { type: 'number' as const, label: 'O2', validationRules: [{ type: 'min' as const, value: 50, message: 'Low' }] };
    expect(validateInput(input, '40')).toEqual(['Low']);
    expect(validateInput(input, '200')).toEqual([]);
    expect(validateInput(input, 'abc')).toContain('Enter a number.');
    expect(
      validateInput({ type: 'number', validationRules: [{ type: 'range', min: 0.5, max: 1.6, message: 'Range' }] }, '1.7'),
    ).toEqual(['Range']);
  });
});
