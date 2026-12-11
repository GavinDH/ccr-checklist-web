// Ported from the native app (src/features/checklists/cellCalibration.ts).
// Cell linearity: the expected oxygen millivolts of a cell are air_mV / 0.21;
// the measured oxygen mV is compared to that as a percentage.

export type CellCalibrationPhase = Record<string, string>;

export type CellCalibrationValue = {
  air?: CellCalibrationPhase;
  oxygen?: CellCalibrationPhase;
};

export type CellCalibrationResultState = 'ok' | 'warning' | 'invalid';

export type CellCalibrationResult = {
  cellId: string;
  airVoltage: number | null;
  oxygenVoltage: number | null;
  theoreticalValue: number | null;
  percentage: number | null;
  state: CellCalibrationResultState;
};

export const AIR_O2_FRACTION = 0.21;

export function cellIds(cellCount: number): string[] {
  return Array.from({ length: cellCount }, (_, index) => `c${index + 1}`);
}

export function createEmptyCellCalibrationPhase(cellCount: number): CellCalibrationPhase {
  return Object.fromEntries(cellIds(cellCount).map((id) => [id, '']));
}

export function createEmptyCellCalibrationValue(cellCount: number): CellCalibrationValue {
  return { air: createEmptyCellCalibrationPhase(cellCount), oxygen: createEmptyCellCalibrationPhase(cellCount) };
}

export function parseVoltage(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function calculateCellCalibrationResults(
  value: CellCalibrationValue,
  cellCount: number,
  thresholdPercentage: number,
): CellCalibrationResult[] {
  const minPercentage = 100 - thresholdPercentage;
  const maxPercentage = 100 + thresholdPercentage;

  return cellIds(cellCount).map((cellId) => {
    const airVoltage = parseVoltage(value.air?.[cellId]);
    const oxygenVoltage = parseVoltage(value.oxygen?.[cellId]);
    const theoreticalValue = airVoltage ? airVoltage / AIR_O2_FRACTION : null;

    if (!airVoltage || !oxygenVoltage || !theoreticalValue) {
      return { cellId, airVoltage, oxygenVoltage, theoreticalValue, percentage: null, state: 'invalid' };
    }

    const percentage = (oxygenVoltage / theoreticalValue) * 100;
    const state = percentage >= minPercentage && percentage <= maxPercentage ? 'ok' : 'warning';
    return { cellId, airVoltage, oxygenVoltage, theoreticalValue, percentage, state };
  });
}

export function hasCompleteCalibrationPhase(value: CellCalibrationValue, phase: 'air' | 'oxygen', cellCount: number) {
  return cellIds(cellCount).every((cellId) => parseVoltage(value[phase]?.[cellId]) !== null);
}

export function parseCellCalibrationValue(value: string | null): CellCalibrationValue | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as CellCalibrationValue;
    if (parsed && typeof parsed === 'object') {
      const result: CellCalibrationValue = {};
      if (parsed.air && typeof parsed.air === 'object') result.air = parsed.air;
      if (parsed.oxygen && typeof parsed.oxygen === 'object') result.oxygen = parsed.oxygen;
      if (result.air || result.oxygen) return result;
    }
  } catch {
    return null;
  }
  return null;
}

export type LinearityVerdict = 'incomplete' | 'approved' | 'warning';

export function linearityVerdict(
  value: CellCalibrationValue | null,
  cellCount: number,
  threshold: number,
): { verdict: LinearityVerdict; results: CellCalibrationResult[] } {
  const v = value ?? {};
  const results = calculateCellCalibrationResults(v, cellCount, threshold);
  const complete = hasCompleteCalibrationPhase(v, 'air', cellCount) && hasCompleteCalibrationPhase(v, 'oxygen', cellCount);
  if (!complete) return { verdict: 'incomplete', results };
  return { verdict: results.every((r) => r.state === 'ok') ? 'approved' : 'warning', results };
}
