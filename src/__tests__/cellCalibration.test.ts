import { describe, expect, it } from 'vitest';
import {
  calculateCellCalibrationResults,
  hasCompleteCalibrationPhase,
  linearityVerdict,
  parseCellCalibrationValue,
} from '../lib/cellCalibration';

describe('cell linearity', () => {
  it('compares oxygen mV with air mV / 0.21', () => {
    const [r] = calculateCellCalibrationResults({ air: { c1: '10.5' }, oxygen: { c1: '50' } }, 1, 5);
    expect(r.theoreticalValue).toBeCloseTo(50);
    expect(r.percentage).toBeCloseTo(100);
    expect(r.state).toBe('ok');
  });

  it('warns outside the threshold and accepts comma decimals', () => {
    const results = calculateCellCalibrationResults(
      { air: { c1: '10,5', c2: '10.5', c3: '10.5' }, oxygen: { c1: '52', c2: '47', c3: '53' } },
      3,
      5,
    );
    expect(results.map((r) => r.state)).toEqual(['ok', 'warning', 'warning']);
    expect(results[1].percentage).toBeCloseTo(94);
  });

  it('marks missing or non-positive values invalid', () => {
    const results = calculateCellCalibrationResults({ air: { c1: '', c2: '0' }, oxygen: { c1: '50', c2: '50' } }, 2, 5);
    expect(results.every((r) => r.state === 'invalid')).toBe(true);
  });

  it('reports completeness and verdicts', () => {
    const value = { air: { c1: '10', c2: '10', c3: '10' }, oxygen: { c1: '47.6', c2: '47.6', c3: '' } };
    expect(hasCompleteCalibrationPhase(value, 'air', 3)).toBe(true);
    expect(hasCompleteCalibrationPhase(value, 'oxygen', 3)).toBe(false);
    expect(linearityVerdict(value, 3, 5).verdict).toBe('incomplete');
    expect(linearityVerdict({ ...value, oxygen: { c1: '47.6', c2: '47.6', c3: '47.6' } }, 3, 5).verdict).toBe('approved');
    expect(linearityVerdict({ ...value, oxygen: { c1: '40', c2: '47.6', c3: '47.6' } }, 3, 5).verdict).toBe('warning');
  });

  it('parses stored values defensively', () => {
    expect(parseCellCalibrationValue('{"air":{"c1":"1"}}')).toEqual({ air: { c1: '1' } });
    expect(parseCellCalibrationValue('not json')).toBeNull();
    expect(parseCellCalibrationValue('{}')).toBeNull();
  });
});
