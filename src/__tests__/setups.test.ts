import { describe, expect, it } from 'vitest';
import {
  changeLead,
  cylinder,
  emptyConfig,
  leadDiff,
  leadTotals,
  logEvaluation,
  newSetup,
  parseSetup,
  pendingChange,
  serializeSetup,
  setupFileName,
  setupSignature,
  setupStatus,
  type LeadPlacement,
  type SetupConfig,
} from '../lib/setups';
import { ChecklistStore, DuplicateSetupError } from '../storage/ChecklistStore';
import { MemoryBackend } from '../storage/MemoryBackend';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

const lead = (location: string, side: LeadPlacement['side'], kg: number): LeadPlacement => ({
  id: `${location}-${side}`,
  location,
  side,
  kg,
  note: '',
});

function sidemountConfig(): SetupConfig {
  return {
    ...emptyConfig(),
    unit: 'Kiss Sidewinder',
    suit: { type: 'drysuit', thickness: '', material: 'Trilaminate', undergarment: '200 g', extras: '' },
  };
}

const startLead = [lead('harness-pocket', 'left', 1), lead('harness-pocket', 'right', 1), lead('butt-plate', 'center', 2)];

describe('setups', () => {
  it('adds up lead per side', () => {
    expect(leadTotals(startLead)).toEqual({ total: 4, left: 1, center: 2, right: 1 });
  });

  it('identifies a setup by its gear, not by name, order or spacing', () => {
    const a = sidemountConfig();
    const b: SetupConfig = { ...a, unit: '  kiss   sidewinder ', cylinders: [...a.cylinders].reverse() };
    expect(setupSignature(a)).toBe(setupSignature(b));
    expect(setupSignature(a)).not.toBe(setupSignature({ ...a, water: 'fresh' }));
    expect(setupSignature(a)).not.toBe(
      setupSignature({ ...a, cylinders: [...a.cylinders, cylinder({ role: 'stage', position: 'right' })] }),
    );
    expect(setupSignature(a)).not.toBe(setupSignature({ ...a, suit: { ...a.suit, undergarment: '400 g' } }));
  });

  it('tracks status through dives and lead changes', () => {
    let s = newSetup('Test', sidemountConfig(), startLead);
    expect(setupStatus(s)).toBe('untested');

    s = logEvaluation(s, { verdict: 'not-happy', feel: ['feet-heavy'], site: '', notes: '', nextChange: 'Move 1 kg up' });
    expect(setupStatus(s)).toBe('needs-work');
    expect(pendingChange(s)).toBe('Move 1 kg up');

    const moved = [lead('harness-pocket', 'left', 1), lead('harness-pocket', 'right', 1), lead('upper-trim-pocket', 'left', 0.5), lead('upper-trim-pocket', 'right', 0.5), lead('butt-plate', 'center', 1)];
    s = changeLead(s, moved, 'Feet heavy');
    expect(setupStatus(s)).toBe('changed');
    expect(pendingChange(s)).toBeNull();
    expect(s.history.at(-1)).toMatchObject({ type: 'lead-change', reason: 'Feet heavy' });
    expect(leadDiff(startLead, moved)).toEqual([
      'Butt plate / butt pocket: 2 kg → 1 kg',
      'Left upper trim pocket (shoulder / chest): 0 kg → 0.5 kg',
      'Right upper trim pocket (shoulder / chest): 0 kg → 0.5 kg',
    ]);

    s = logEvaluation(s, { verdict: 'happy', feel: [], site: 'Zeeland', notes: '', nextChange: 'ignored' });
    expect(setupStatus(s)).toBe('balanced');
    expect(s.history).toHaveLength(4);
  });

  it('writes a readable file and reads it back unchanged', () => {
    let s = newSetup('Sidemount: CCR / dry', sidemountConfig(), startLead, 'Use the long hose');
    s = logEvaluation(s, { verdict: 'not-happy', feel: ['rolls-left'], site: 'Quarry', notes: 'cold', nextChange: 'Add 0.5 kg right' });
    const text = serializeSetup({ ...s, id: 'file-1' });
    expect(setupFileName(s)).toBe('Sidemount- CCR - dry.md');
    expect(text).toContain('# Sidemount: CCR / dry');
    expect(text).toContain('**Total lead:** 4 kg (left 1 kg · centre 2 kg · right 1 kg)');
    expect(text).toContain('| Butt plate / butt pocket | Centre | 2 kg |');
    expect(text).toContain('Next change to try:** Add 0.5 kg right');
    expect(text).toContain('Felt: Rolls left');
    expect(parseSetup(text, 'file-1')).toEqual({ ...s, id: 'file-1' });
  });

  it('keeps one page per configuration and name', async () => {
    const store = new ChecklistStore(new MemoryBackend(memoryStorage()));
    await store.init();
    const first = await store.saveSetup(newSetup('Sidemount dry', sidemountConfig(), startLead));
    expect(first.id).toBeTruthy();

    await expect(store.saveSetup(newSetup('Another name', sidemountConfig(), []))).rejects.toBeInstanceOf(DuplicateSetupError);
    await expect(
      store.saveSetup(newSetup('sidemount DRY', { ...sidemountConfig(), water: 'fresh' }, [])),
    ).rejects.toThrow(/already called/);

    const fresh = await store.saveSetup(newSetup('Sidemount dry fresh', { ...sidemountConfig(), water: 'fresh' }, []));
    // Updating an existing setup is not a duplicate of itself.
    await store.saveSetup(logEvaluation(first, { verdict: 'happy', feel: [], site: '', notes: '', nextChange: '' }));

    const list = await store.listSetups();
    expect(list.map((s) => [s.name, s.status])).toEqual([
      ['Sidemount dry', 'balanced'],
      ['Sidemount dry fresh', 'untested'],
    ]);
    expect(list[1].id).toBe(fresh.id);
  });
});
