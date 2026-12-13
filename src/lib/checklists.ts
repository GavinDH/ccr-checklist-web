import type {
  CellCount,
  ChecklistDefinition,
  ChecklistItemDefinition,
  ChecklistItemInput,
  ChecklistValidationRule,
} from './types';

export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const asString = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const asCellCount = (v: unknown): CellCount => (v === 4 || v === 5 ? v : 3);

/**
 * Turns (possibly hand-edited) JSON from Drive into a valid checklist definition.
 * Unknown fields are dropped, missing ones get sensible defaults, and ids are made unique.
 * Throws with a readable message when the file can't be used.
 */
export function normalizeChecklist(raw: unknown, fallbackId: string): ChecklistDefinition {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('The file must contain a JSON object.');
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.items)) throw new Error('"items" must be a list of checklist items.');

  const usedIds = new Set<string>();
  const items = data.items.map((value, index): ChecklistItemDefinition => {
    const item = (typeof value === 'string' ? { title: value } : value) as Record<string, unknown>;
    if (!item || typeof item !== 'object') throw new Error(`Item ${index + 1} is not valid.`);
    const title = asString(item.title).trim() || `Checklist item ${index + 1}`;
    let id = slugify(asString(item.id) || title) || `check-${index + 1}`;
    while (usedIds.has(id)) id = `${id}-${index + 1}`;
    usedIds.add(id);

    const result: ChecklistItemDefinition = {
      id,
      title,
      detail: asString(item.detail),
      criticality: item.criticality === 'critical' ? 'critical' : 'standard',
      notesEnabled: item.notesEnabled === undefined ? true : Boolean(item.notesEnabled),
    };
    const expectedAction = asString(item.expectedAction).trim();
    if (expectedAction) result.expectedAction = expectedAction;

    const cal = item.cellCalibration as Record<string, unknown> | undefined;
    if (cal && typeof cal === 'object' && cal.enabled !== false) {
      result.cellCalibration = {
        enabled: true,
        cellCount: asCellCount(cal.cellCount),
        groupId: asString(cal.groupId) || 'cells',
        phase: cal.phase === 'oxygen' || cal.phase === 'both' ? cal.phase : 'air',
      };
    }
    const lin = item.linearityCheck as Record<string, unknown> | undefined;
    if (lin && typeof lin === 'object' && lin.enabled !== false) {
      result.linearityCheck = {
        enabled: true,
        cellCount: asCellCount(lin.cellCount),
        groupId: asString(lin.groupId) || 'cells',
      };
    }
    const pair = item.photoPair as Record<string, unknown> | undefined;
    if (pair && typeof pair === 'object' && pair.enabled !== false) {
      const minutes = Number(pair.waitMinutes);
      result.photoPair = {
        enabled: true,
        waitMinutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(60, minutes) : 2,
      };
    }
    const input = item.input as Record<string, unknown> | undefined;
    if (input && typeof input === 'object' && ['number', 'text', 'choice'].includes(asString(input.type))) {
      const normalizedInput: ChecklistItemInput = { type: input.type as ChecklistItemInput['type'] };
      for (const key of ['label', 'unit', 'placeholder'] as const) {
        const v = asString(input[key]);
        if (v) normalizedInput[key] = v;
      }
      if (input.required) normalizedInput.required = true;
      if (Array.isArray(input.options)) normalizedInput.options = input.options.map(String);
      if (Array.isArray(input.validationRules)) {
        normalizedInput.validationRules = (input.validationRules as ChecklistValidationRule[]).filter(
          (r) => r && typeof r === 'object' && typeof r.type === 'string',
        );
      }
      result.input = normalizedInput;
    }
    return result;
  });

  return {
    id: slugify(asString(data.id)) || slugify(fallbackId) || 'checklist',
    name: asString(data.name).trim() || fallbackId,
    rebreather: asString(data.rebreather),
    version: asString(data.version, '1') || '1',
    description: asString(data.description),
    author: asString(data.author),
    updatedAt: asString(data.updatedAt) || new Date(0).toISOString(),
    items,
  };
}

export function parseChecklistJson(text: string, fallbackId: string): ChecklistDefinition {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new Error(`Invalid JSON: ${(e as Error).message}`);
  }
  return normalizeChecklist(raw, fallbackId);
}

export function serializeChecklist(checklist: ChecklistDefinition): string {
  return JSON.stringify(checklist, null, 2) + '\n';
}

export function checklistFileName(checklist: ChecklistDefinition): string {
  return `${checklist.id}.json`;
}

/**
 * Checks an entered value against the item's validation rules.
 * Like the native app, these are warnings: they never block progression.
 */
export function validateInput(input: ChecklistItemInput | undefined, value: string): string[] {
  if (!input || input.type === 'none') return [];
  const trimmed = value.trim();
  const messages: string[] = [];
  if (input.required && !trimmed) messages.push(`${input.label ?? 'A value'} is required.`);
  if (!trimmed) return messages;
  const num = Number(trimmed.replace(',', '.'));
  for (const rule of input.validationRules ?? []) {
    let ok = true;
    switch (rule.type) {
      case 'min':
        ok = Number.isFinite(num) && num >= Number(rule.value);
        break;
      case 'max':
        ok = Number.isFinite(num) && num <= Number(rule.value);
        break;
      case 'range':
        ok = Number.isFinite(num) && (rule.min === undefined || num >= rule.min) && (rule.max === undefined || num <= rule.max);
        break;
      case 'regex':
        try {
          ok = new RegExp(String(rule.value)).test(trimmed);
        } catch {
          ok = true;
        }
        break;
      case 'required':
        ok = trimmed.length > 0;
        break;
    }
    if (!ok) messages.push(rule.message);
  }
  if (input.type === 'number' && !Number.isFinite(num)) messages.push('Enter a number.');
  return messages;
}

// ---------------------------------------------------------------------------
// Default checklist, identical to the native app's bundled definition.
// Written to the Drive "Checklists" folder the first time a user signs in.
// ---------------------------------------------------------------------------

export const DEFAULT_CHECKLISTS: ChecklistDefinition[] = [
  {
    id: 'kiss-sidewinder-pre-dive',
    name: 'Kiss Sidewinder Protec',
    description: 'Based on Protec (Adapted from Edd Sorenson)',
    rebreather: 'Kiss Sidewinder',
    version: '2026.1',
    author: 'CCR Checklist Core',
    updatedAt: '2026-05-23T00:00:00.000Z',
    items: [
      {
        id: 'turn-on-computer-air-millivolts',
        title: 'Turn on computer, note millivolts',
        detail: 'Assure cells mesure AIR. Write down the millivolts for all cells',
        criticality: 'critical',
        cellCalibration: { enabled: true, groupId: 'kiss-sidewinder-linearity', phase: 'air', cellCount: 3 },
        notesEnabled: true,
      },
      {
        id: 'computer-batery',
        title: 'Check voltage',
        detail: 'Assure the battery voltage is higher than 1.25 volts',
        criticality: 'critical',
        notesEnabled: true,
      },
      {
        id: 'pack-and-screen',
        title: 'Pack canisters, put screen in place',
        detail:
          'Asure canisters are pact correctly, Place dust filter on inhalations side and place screens on canisters.',
        criticality: 'critical',
        notesEnabled: true,
      },
      {
        id: 'inspect-and-lube',
        title: 'Inspect and lube canister o-rings',
        detail: 'Inspect and lubricate canister o-rings before assembly.',
        criticality: 'critical',
        notesEnabled: true,
      },
      {
        id: 'mount-counterlung',
        title: 'Inspect and lube counterlung o-rings, mount counterlung',
        detail: 'Attach towers, secure with plastic clip, attach top boltsnaps to harness.',
        criticality: 'critical',
        notesEnabled: true,
      },
      {
        id: 'install-loop',
        title: 'Inspect and lube loop o-rings, install loop',
        detail: 'Install loop to towers. Verify EXHALE goes to RIGHT tower and bayonets are closed.',
        criticality: 'critical',
        notesEnabled: true,
      },
      {
        id: 'mount-o2',
        title: 'Mount O2 and route hose',
        detail: 'Mount O2, properly route hose and first stage. Leave tank off.',
        criticality: 'critical',
        notesEnabled: true,
      },
      {
        id: 'negative-check-air',
        title: 'Perform negative check on air',
        detail: 'Negative pressure check should hold .18/.19.',
        criticality: 'critical',
        photoPair: { enabled: true, waitMinutes: 2 },
        notesEnabled: true,
      },
      {
        id: 'oxygen-flush-high-millivolts',
        title: 'Flush with oxygen, note high millivolts',
        detail:
          'Open mouthpiece slightly, flush with oxygen, monitor cells for smooth even increases, and enter the high O2 millivolts.',
        criticality: 'critical',
        expectedAction: 'Record only the high cell millivolts in oxygen here.',
        cellCalibration: { enabled: true, groupId: 'kiss-sidewinder-linearity', phase: 'oxygen', cellCount: 3 },
        notesEnabled: true,
      },
      {
        id: 'verify-cell-linearity',
        title: 'Verify cell linearity',
        detail:
          'Confirm the oxygen cells respond linearly when comparing the air millivolts against the oxygen millivolts.',
        criticality: 'critical',
        expectedAction: 'Review the calculated linearity result and confirm the cells respond linearly.',
        linearityCheck: { enabled: true, groupId: 'kiss-sidewinder-linearity', cellCount: 3 },
        notesEnabled: true,
      },
      {
        id: 'positive-check',
        title: 'Perform positive check',
        detail: 'Check that cells maintain above 1.00',
        criticality: 'critical',
        photoPair: { enabled: true, waitMinutes: 2 },
        notesEnabled: true,
      },
      {
        id: 'ambient-pressure-close-ds',
        title: 'Open mouthpiece to ambient pressure, close DSV',
        detail: 'Return the loop to ambient pressure and close DSV.',
        criticality: 'critical',
        notesEnabled: true,
      },
    ],
  },
];
