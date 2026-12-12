/*
 * Dive setups: one page per unique gear configuration, with where the lead
 * sits, how much there is, and a history of every lead change and every
 * "was I balanced?" evaluation. Stored as one readable Markdown file per setup
 * in the Setups folder of the user's Drive.
 */

import { DATA_MARKER, formatDateTime } from './sessionFile';

// ----- types ------------------------------------------------------------------

export type MountStyle = 'sidemount' | 'backmount-single' | 'backmount-doubles' | 'other';
export type BreathingSystem = 'ccr' | 'open-circuit';
export type WaterType = 'salt' | 'fresh';
export type SuitType = 'drysuit' | 'wetsuit' | 'semi-dry' | 'none';
export type CylinderMaterial = 'steel' | 'aluminium' | 'carbon';
export type CylinderRole = 'main' | 'diluent' | 'oxygen' | 'bailout' | 'stage' | 'deco' | 'argon' | 'other';
export type CylinderPosition = 'back' | 'left' | 'right' | 'unit' | 'other';
export type Side = 'left' | 'center' | 'right';
export type AccessoryKind =
  | 'canister-light'
  | 'primary-light'
  | 'backup-light'
  | 'reel'
  | 'spool-smb'
  | 'camera'
  | 'scooter'
  | 'computer'
  | 'cutting-tool'
  | 'other';
export type AccessoryPosition =
  | 'right-hip'
  | 'left-hip'
  | 'butt-plate'
  | 'chest'
  | 'left-shoulder'
  | 'right-shoulder'
  | 'wrist'
  | 'pocket'
  | 'cylinder'
  | 'other';
export type TrimFeel =
  | 'overweighted'
  | 'underweighted'
  | 'head-heavy'
  | 'feet-heavy'
  | 'rolls-left'
  | 'rolls-right'
  | 'light-at-stop'
  | 'cylinders-float';
export type Verdict = 'happy' | 'not-happy';
/** balanced = last dive was good; needs-work = last dive was not; untested = never logged; changed = lead changed since the last log. */
export type SetupStatus = 'balanced' | 'needs-work' | 'untested' | 'changed';

export interface Suit {
  type: SuitType;
  /** Free text such as "7 mm" or "5/4 mm" (wetsuits, semi-dry and neoprene drysuits). */
  thickness: string;
  /** Drysuit shell, e.g. trilaminate or neoprene. */
  material: string;
  undergarment: string;
  /** Hood, gloves, heated vest… */
  extras: string;
}

export interface Cylinder {
  id: string;
  role: CylinderRole;
  material: CylinderMaterial;
  /** e.g. "AL80", "12 L", "3 L". */
  size: string;
  count: number;
  position: CylinderPosition;
}

export interface Accessory {
  id: string;
  kind: AccessoryKind;
  label: string;
  position: AccessoryPosition;
}

export interface LeadPlacement {
  id: string;
  location: string;
  side: Side;
  kg: number;
  note: string;
}

export interface SetupConfig {
  mount: MountStyle;
  breathing: BreathingSystem;
  /** CCR model or regulator set, e.g. "Kiss Sidewinder". */
  unit: string;
  water: WaterType;
  suit: Suit;
  cylinders: Cylinder[];
  accessories: Accessory[];
}

export type SetupHistoryEntry =
  | { id: string; type: 'created'; at: string; lead: LeadPlacement[] }
  | { id: string; type: 'lead-change'; at: string; before: LeadPlacement[]; after: LeadPlacement[]; reason: string }
  | {
      id: string;
      type: 'evaluation';
      at: string;
      verdict: Verdict;
      feel: TrimFeel[];
      site: string;
      notes: string;
      nextChange: string;
      lead: LeadPlacement[];
    };

export interface DiveSetup {
  /** File id in Drive (not stored in the file itself). */
  id: string;
  version: 1;
  name: string;
  createdAt: string;
  updatedAt: string;
  config: SetupConfig;
  lead: LeadPlacement[];
  /** Oldest first. */
  history: SetupHistoryEntry[];
  notes: string;
}

export interface SetupSummary {
  id: string;
  name: string;
  status: SetupStatus;
  /** null when the file could not be read. */
  config: SetupConfig | null;
  totals: LeadTotals;
  lastEvaluatedAt: string | null;
  /** "What I want to change" from the last unhappy dive, until the lead is changed. */
  nextChange: string | null;
  updatedAt: string;
  signature: string;
  error?: string;
}

// ----- labels & catalogues ----------------------------------------------------

export const MOUNT_LABEL: Record<MountStyle, string> = {
  sidemount: 'Sidemount',
  'backmount-single': 'Backmount single',
  'backmount-doubles': 'Backmount doubles',
  other: 'Other',
};
export const BREATHING_LABEL: Record<BreathingSystem, string> = { ccr: 'CCR', 'open-circuit': 'Open circuit' };
export const WATER_LABEL: Record<WaterType, string> = { salt: 'Salt water', fresh: 'Fresh water' };
export const SUIT_LABEL: Record<SuitType, string> = {
  drysuit: 'Drysuit',
  wetsuit: 'Wetsuit',
  'semi-dry': 'Semi-dry',
  none: 'No suit',
};
export const MATERIAL_LABEL: Record<CylinderMaterial, string> = { steel: 'Steel', aluminium: 'Aluminium', carbon: 'Carbon' };
export const ROLE_LABEL: Record<CylinderRole, string> = {
  main: 'Main / back gas',
  diluent: 'Diluent',
  oxygen: 'Oxygen',
  bailout: 'Bailout',
  stage: 'Stage',
  deco: 'Deco',
  argon: 'Argon (suit)',
  other: 'Other',
};
export const CYLINDER_POSITION_LABEL: Record<CylinderPosition, string> = {
  back: 'On the back',
  left: 'Left side',
  right: 'Right side',
  unit: 'In / on the unit',
  other: 'Other',
};
export const SIDE_LABEL: Record<Side, string> = { left: 'Left', center: 'Centre', right: 'Right' };
export const ACCESSORY_LABEL: Record<AccessoryKind, string> = {
  'canister-light': 'Canister light',
  'primary-light': 'Primary light (no canister)',
  'backup-light': 'Backup light',
  reel: 'Reel',
  'spool-smb': 'Spool / SMB',
  camera: 'Camera',
  scooter: 'Scooter',
  computer: 'Computer / HUD',
  'cutting-tool': 'Cutting tool',
  other: 'Other',
};
export const ACCESSORY_POSITION_LABEL: Record<AccessoryPosition, string> = {
  'right-hip': 'Right hip',
  'left-hip': 'Left hip',
  'butt-plate': 'Butt plate',
  chest: 'Chest',
  'left-shoulder': 'Left shoulder',
  'right-shoulder': 'Right shoulder',
  wrist: 'Wrist',
  pocket: 'Pocket',
  cylinder: 'On a cylinder',
  other: 'Other',
};
export const FEEL_LABEL: Record<TrimFeel, string> = {
  overweighted: 'Overweighted',
  underweighted: 'Underweighted',
  'head-heavy': 'Head heavy',
  'feet-heavy': 'Feet heavy',
  'rolls-left': 'Rolls left',
  'rolls-right': 'Rolls right',
  'light-at-stop': 'Light at the stop',
  'cylinders-float': 'Cylinders float when empty',
};
export const STATUS_TEXT: Record<SetupStatus, string> = {
  balanced: 'Balanced',
  'needs-work': 'Needs tuning',
  untested: 'Not dived yet',
  changed: 'Lead changed, test it',
};

type LocationGroup = 'sidemount' | 'backmount' | 'ccr' | 'any';

export interface LeadLocationDef {
  id: string;
  label: string;
  sides: Side[];
  group: LocationGroup;
}

const LR: Side[] = ['left', 'right'];
const C: Side[] = ['center'];
const ALL: Side[] = ['left', 'center', 'right'];

/** Where lead can go. The editor shows the ones that fit the configuration (plus any already in use). */
export const LEAD_LOCATIONS: LeadLocationDef[] = [
  { id: 'harness-pocket', label: 'Harness weight pocket', sides: LR, group: 'sidemount' },
  { id: 'upper-trim-pocket', label: 'Upper trim pocket (shoulder / chest)', sides: LR, group: 'sidemount' },
  { id: 'waist-trim-pocket', label: 'Waist trim pocket', sides: LR, group: 'sidemount' },
  { id: 'butt-plate', label: 'Butt plate / butt pocket', sides: C, group: 'sidemount' },
  { id: 'spine-pocket', label: 'Spine / backplate pocket', sides: C, group: 'sidemount' },
  { id: 'integrated-pocket', label: 'Integrated weight pocket', sides: LR, group: 'backmount' },
  { id: 'cam-band-trim', label: 'Trim pocket on cam band', sides: LR, group: 'backmount' },
  { id: 'v-weight', label: 'V-weight / centre weight', sides: C, group: 'backmount' },
  { id: 'backplate-weight', label: 'Backplate / tail weight', sides: C, group: 'backmount' },
  { id: 'unit-ballast', label: 'Weights on the unit', sides: ALL, group: 'ccr' },
  { id: 'counterlung-pocket', label: 'Counterlung weight pocket', sides: LR, group: 'ccr' },
  { id: 'cylinder-weight', label: 'Weight on a cylinder', sides: ALL, group: 'any' },
  { id: 'weight-belt', label: 'Weight belt', sides: ALL, group: 'any' },
  { id: 'suit-pocket', label: 'Suit / thigh pocket', sides: LR, group: 'any' },
  { id: 'ankle', label: 'Ankle weights', sides: LR, group: 'any' },
  { id: 'other', label: 'Other (describe in the note)', sides: ALL, group: 'any' },
];

export function locationDef(id: string): LeadLocationDef {
  return LEAD_LOCATIONS.find((l) => l.id === id) ?? { id, label: id, sides: ALL, group: 'any' };
}

export function locationsFor(config: Pick<SetupConfig, 'mount' | 'breathing'>, inUse: string[] = []): LeadLocationDef[] {
  const groups = new Set<LocationGroup>(['any']);
  if (config.mount === 'sidemount') groups.add('sidemount');
  if (config.mount === 'backmount-single' || config.mount === 'backmount-doubles') groups.add('backmount');
  if (config.mount === 'other') {
    groups.add('sidemount');
    groups.add('backmount');
  }
  if (config.breathing === 'ccr') groups.add('ccr');
  return LEAD_LOCATIONS.filter((l) => groups.has(l.group) || inUse.includes(l.id));
}

// ----- factories ----------------------------------------------------------------

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
}

export function cylinder(partial: Partial<Cylinder>): Cylinder {
  return { id: newId(), role: 'main', material: 'aluminium', size: 'AL80', count: 1, position: 'back', ...partial };
}

/** Typical cylinders for a configuration; used to prefill a new setup. */
export function typicalCylinders(mount: MountStyle, breathing: BreathingSystem): Cylinder[] {
  if (breathing === 'ccr') {
    if (mount === 'sidemount') {
      return [
        cylinder({ role: 'diluent', material: 'steel', size: '3 L', position: 'unit' }),
        cylinder({ role: 'oxygen', material: 'steel', size: '3 L', position: 'unit' }),
        cylinder({ role: 'bailout', material: 'aluminium', size: 'AL80', position: 'left' }),
      ];
    }
    return [
      cylinder({ role: 'diluent', material: 'steel', size: '3 L', position: 'unit' }),
      cylinder({ role: 'oxygen', material: 'steel', size: '3 L', position: 'unit' }),
      cylinder({ role: 'bailout', material: 'aluminium', size: 'AL40', position: 'left' }),
    ];
  }
  switch (mount) {
    case 'sidemount':
      return [
        cylinder({ material: 'aluminium', size: 'AL80', position: 'left' }),
        cylinder({ material: 'aluminium', size: 'AL80', position: 'right' }),
      ];
    case 'backmount-doubles':
      return [cylinder({ material: 'steel', size: '12 L', count: 2, position: 'back' })];
    default:
      return [cylinder({ material: 'steel', size: '12 L', position: 'back' })];
  }
}

export function emptyConfig(): SetupConfig {
  return {
    mount: 'sidemount',
    breathing: 'ccr',
    unit: '',
    water: 'salt',
    suit: { type: 'drysuit', thickness: '', material: '', undergarment: '', extras: '' },
    cylinders: typicalCylinders('sidemount', 'ccr'),
    accessories: [],
  };
}

export function newSetup(name: string, config: SetupConfig, lead: LeadPlacement[], notes = ''): DiveSetup {
  const now = new Date().toISOString();
  return {
    id: '',
    version: 1,
    name: name.trim(),
    createdAt: now,
    updatedAt: now,
    config,
    lead,
    notes,
    history: [{ id: newId(), type: 'created', at: now, lead }],
  };
}

// ----- derived values -----------------------------------------------------------

export interface LeadTotals {
  total: number;
  left: number;
  center: number;
  right: number;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function leadTotals(lead: LeadPlacement[]): LeadTotals {
  const t = { total: 0, left: 0, center: 0, right: 0 };
  for (const p of lead) {
    const kg = Number.isFinite(p.kg) ? p.kg : 0;
    t.total += kg;
    t[p.side] += kg;
  }
  return { total: round(t.total), left: round(t.left), center: round(t.center), right: round(t.right) };
}

export function formatKg(kg: number): string {
  return `${(Math.round(kg * 10) / 10).toFixed(1).replace(/\.0$/, '')} kg`;
}

export function setupStatus(setup: Pick<DiveSetup, 'history'>): SetupStatus {
  for (let i = setup.history.length - 1; i >= 0; i--) {
    const entry = setup.history[i];
    if (entry.type === 'lead-change') return 'changed';
    if (entry.type === 'evaluation') return entry.verdict === 'happy' ? 'balanced' : 'needs-work';
  }
  return 'untested';
}

export function lastEvaluation(setup: Pick<DiveSetup, 'history'>) {
  for (let i = setup.history.length - 1; i >= 0; i--) {
    const entry = setup.history[i];
    if (entry.type === 'evaluation') return entry;
  }
  return null;
}

/** The most recent "what I want to change" that has not been followed by a lead change yet. */
export function pendingChange(setup: Pick<DiveSetup, 'history'>): string | null {
  for (let i = setup.history.length - 1; i >= 0; i--) {
    const entry = setup.history[i];
    if (entry.type === 'lead-change') return null;
    if (entry.type === 'evaluation') return entry.verdict === 'not-happy' && entry.nextChange.trim() ? entry.nextChange.trim() : null;
  }
  return null;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Identity of a setup: everything about the gear and environment, but not the
 * name, the lead or the notes. Two pages may never share a signature, so each
 * unique configuration has exactly one page (and one history).
 */
export function setupSignature(config: SetupConfig): string {
  const cylinders = config.cylinders
    .map((c) => [c.role, c.material, norm(c.size), Math.max(1, c.count || 1), c.position].join('|'))
    .sort();
  const accessories = config.accessories.map((a) => [a.kind, norm(a.label), a.position].join('|')).sort();
  const suit = config.suit;
  return JSON.stringify([
    config.mount,
    config.breathing,
    norm(config.unit),
    config.water,
    suit.type,
    suit.type === 'none' ? '' : norm(suit.thickness),
    suit.type === 'none' ? '' : norm(suit.material),
    suit.type === 'drysuit' ? norm(suit.undergarment) : '',
    norm(suit.extras),
    cylinders,
    accessories,
  ]);
}

export function summarize(setup: DiveSetup): SetupSummary {
  return {
    id: setup.id,
    name: setup.name,
    status: setupStatus(setup),
    config: setup.config,
    totals: leadTotals(setup.lead),
    lastEvaluatedAt: lastEvaluation(setup)?.at ?? null,
    nextChange: pendingChange(setup),
    updatedAt: setup.updatedAt,
    signature: setupSignature(setup.config),
  };
}

export function sameLead(a: LeadPlacement[], b: LeadPlacement[]): boolean {
  const key = (l: LeadPlacement[]) =>
    l
      .filter((p) => p.kg > 0)
      .map((p) => `${p.location}|${p.side}|${round(p.kg)}|${p.note.trim()}`)
      .sort()
      .join(';');
  return key(a) === key(b);
}

/** Short description of the gear, e.g. "Sidemount · CCR · Drysuit · Salt water". */
export function configTags(config: SetupConfig): string[] {
  const suit =
    config.suit.type === 'none'
      ? null
      : [SUIT_LABEL[config.suit.type], config.suit.type !== 'drysuit' && config.suit.thickness.trim()].filter(Boolean).join(' ');
  return [MOUNT_LABEL[config.mount], BREATHING_LABEL[config.breathing], suit, WATER_LABEL[config.water]].filter(
    (x): x is string => !!x,
  );
}

export function describeCylinder(c: Cylinder): string {
  return `${c.count > 1 ? `${c.count}× ` : ''}${MATERIAL_LABEL[c.material]} ${c.size.trim() || '?'}: ${ROLE_LABEL[c.role]} (${CYLINDER_POSITION_LABEL[c.position].toLowerCase()})`;
}

export function describePlacement(p: LeadPlacement): string {
  const def = locationDef(p.location);
  const label = p.location === 'other' ? p.note.trim() || 'Other' : def.label;
  return def.sides.length > 1 ? `${SIDE_LABEL[p.side]} ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label;
}

/** Human summary of what changed between two lead lists, e.g. "Left harness weight pocket 2 → 1.5 kg". */
export function leadDiff(before: LeadPlacement[], after: LeadPlacement[]): string[] {
  const key = (p: LeadPlacement) => `${p.location}|${p.side}`;
  const sum = (list: LeadPlacement[]) => {
    const m = new Map<string, { p: LeadPlacement; kg: number }>();
    for (const p of list) {
      const k = key(p);
      const cur = m.get(k);
      m.set(k, { p, kg: round((cur?.kg ?? 0) + (p.kg || 0)) });
    }
    return m;
  };
  const a = sum(before);
  const b = sum(after);
  const out: string[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k)?.kg ?? 0;
    const y = b.get(k)?.kg ?? 0;
    if (x === y) continue;
    const p = (b.get(k) ?? a.get(k))!.p;
    out.push(`${describePlacement(p)}: ${formatKg(x)} → ${formatKg(y)}`);
  }
  return out;
}

// ----- file format ----------------------------------------------------------------

export function setupFileName(setup: Pick<DiveSetup, 'name'>): string {
  const safe = setup.name.replace(/[\\/:*?"<>|#]/g, '-').replace(/\s+/g, ' ').trim() || 'Setup';
  return `${safe}.md`;
}

const STATUS_ICON: Record<SetupStatus, string> = { balanced: '✅', 'needs-work': '🔧', untested: '⏳', changed: '🔁' };

function leadTable(lead: LeadPlacement[]): string[] {
  if (lead.length === 0) return ['_No lead._'];
  const rows = ['| Location | Side | Lead | Note |', '|---|---|---:|---|'];
  for (const p of lead) {
    rows.push(`| ${locationDef(p.location).label} | ${SIDE_LABEL[p.side]} | ${formatKg(p.kg)} | ${p.note.replace(/\|/g, '/') || ''} |`);
  }
  const t = leadTotals(lead);
  rows.push(`| **Total** | L ${formatKg(t.left)} · C ${formatKg(t.center)} · R ${formatKg(t.right)} | **${formatKg(t.total)}** | |`);
  return rows;
}

function leadLine(lead: LeadPlacement[]): string {
  if (lead.length === 0) return 'no lead';
  return `${lead.map((p) => `${describePlacement(p)} ${formatKg(p.kg)}`).join(', ')} (total ${formatKg(leadTotals(lead).total)})`;
}

/** Readable Markdown (for humans) followed by the JSON the app reads back. */
export function serializeSetup(setup: DiveSetup): string {
  const { config } = setup;
  const status = setupStatus(setup);
  const t = leadTotals(setup.lead);
  const out: string[] = [
    `# ${setup.name}`,
    '',
    `**Status:** ${STATUS_ICON[status]} ${STATUS_TEXT[status]}  `,
    `**Total lead:** ${formatKg(t.total)} (left ${formatKg(t.left)} · centre ${formatKg(t.center)} · right ${formatKg(t.right)})  `,
    `**Last updated:** ${formatDateTime(setup.updatedAt)}`,
    '',
  ];
  const pending = pendingChange(setup);
  if (pending) out.push(`> 🔧 **Next change to try:** ${pending}`, '');
  out.push(
    '## Configuration',
    '',
    '| | |',
    '|---|---|',
    `| Configuration | ${MOUNT_LABEL[config.mount]} |`,
    `| Breathing | ${BREATHING_LABEL[config.breathing]}${config.unit.trim() ? `: ${config.unit.trim()}` : ''} |`,
    `| Water | ${WATER_LABEL[config.water]} |`,
  );
  const s = config.suit;
  if (s.type !== 'none') {
    const parts = [s.thickness.trim(), s.material.trim()].filter(Boolean).join(', ');
    out.push(`| Exposure suit | ${SUIT_LABEL[s.type]}${parts ? ` (${parts})` : ''} |`);
    if (s.undergarment.trim()) out.push(`| Undergarment | ${s.undergarment.trim()} |`);
  } else {
    out.push('| Exposure suit | None |');
  }
  if (s.extras.trim()) out.push(`| Extras | ${s.extras.trim()} |`);
  out.push('', '### Cylinders', '');
  out.push(...(config.cylinders.length ? config.cylinders.map((c) => `- ${describeCylinder(c)}`) : ['_None._']));
  out.push('', '### Accessories', '');
  out.push(
    ...(config.accessories.length
      ? config.accessories.map(
          (a) => `- ${ACCESSORY_LABEL[a.kind]}${a.label.trim() ? `: ${a.label.trim()}` : ''} (${ACCESSORY_POSITION_LABEL[a.position].toLowerCase()})`,
        )
      : ['_None._']),
  );
  out.push('', '## Current lead', '', ...leadTable(setup.lead), '');
  if (setup.notes.trim()) out.push('## Notes', '', setup.notes.trim(), '');
  out.push('## History', '', '_Newest first._', '');
  for (const entry of [...setup.history].reverse()) {
    if (entry.type === 'created') {
      out.push(`### ${formatDateTime(entry.at)}: Setup created`, '', `- Lead: ${leadLine(entry.lead)}`, '');
    } else if (entry.type === 'lead-change') {
      out.push(`### ${formatDateTime(entry.at)}: 🔁 Lead changed`, '');
      if (entry.reason.trim()) out.push(`- Why: ${entry.reason.trim()}`);
      for (const d of leadDiff(entry.before, entry.after)) out.push(`- ${d}`);
      out.push(`- New lead: ${leadLine(entry.after)}`, '');
    } else {
      out.push(
        `### ${formatDateTime(entry.at)}: ${entry.verdict === 'happy' ? '😊 Happy with the balance' : '🔧 Not happy yet'}`,
        '',
      );
      if (entry.site.trim()) out.push(`- Dive: ${entry.site.trim()}`);
      if (entry.feel.length) out.push(`- Felt: ${entry.feel.map((f) => FEEL_LABEL[f]).join(', ')}`);
      if (entry.notes.trim()) out.push(`- Notes: ${entry.notes.trim()}`);
      if (entry.nextChange.trim()) out.push(`- Want to change: ${entry.nextChange.trim()}`);
      out.push(`- Lead during this dive: ${leadLine(entry.lead)}`, '');
    }
  }
  const { id: _id, ...data } = setup;
  out.push('---', '', DATA_MARKER, '', '```json', JSON.stringify(data, null, 2), '```', '');
  return out.join('\n');
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;
const arr = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [];

function parseLead(v: unknown): LeadPlacement[] {
  return arr(v).map((p) => ({
    id: str(p.id) || newId(),
    location: str(p.location, 'other'),
    side: pick(p.side, ['left', 'center', 'right'] as const, 'center'),
    kg: Number.isFinite(Number(p.kg)) ? Math.max(0, Number(p.kg)) : 0,
    note: str(p.note),
  }));
}

/** Reads the JSON block back. Tolerant of hand edits: unknown values fall back to defaults. */
export function parseSetup(content: string, id: string): DiveSetup {
  const markerAt = content.lastIndexOf(DATA_MARKER);
  const tail = markerAt >= 0 ? content.slice(markerAt) : content;
  const match = /```json\s*\n([\s\S]*?)\n```/.exec(tail);
  if (!match) throw new Error('This setup file has no app data block (was it edited by hand?).');
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(match[1]) as Record<string, unknown>;
  } catch (e) {
    throw new Error(`The data block is not valid JSON: ${(e as Error).message}`);
  }
  const c = (raw.config ?? {}) as Record<string, unknown>;
  const suit = (c.suit ?? {}) as Record<string, unknown>;
  const config: SetupConfig = {
    mount: pick(c.mount, ['sidemount', 'backmount-single', 'backmount-doubles', 'other'] as const, 'other'),
    breathing: pick(c.breathing, ['ccr', 'open-circuit'] as const, 'open-circuit'),
    unit: str(c.unit),
    water: pick(c.water, ['salt', 'fresh'] as const, 'salt'),
    suit: {
      type: pick(suit.type, ['drysuit', 'wetsuit', 'semi-dry', 'none'] as const, 'none'),
      thickness: str(suit.thickness),
      material: str(suit.material),
      undergarment: str(suit.undergarment),
      extras: str(suit.extras),
    },
    cylinders: arr(c.cylinders).map((x) => ({
      id: str(x.id) || newId(),
      role: pick(x.role, Object.keys(ROLE_LABEL) as CylinderRole[], 'other'),
      material: pick(x.material, ['steel', 'aluminium', 'carbon'] as const, 'steel'),
      size: str(x.size),
      count: Math.max(1, Math.round(Number(x.count) || 1)),
      position: pick(x.position, Object.keys(CYLINDER_POSITION_LABEL) as CylinderPosition[], 'other'),
    })),
    accessories: arr(c.accessories).map((x) => ({
      id: str(x.id) || newId(),
      kind: pick(x.kind, Object.keys(ACCESSORY_LABEL) as AccessoryKind[], 'other'),
      label: str(x.label),
      position: pick(x.position, Object.keys(ACCESSORY_POSITION_LABEL) as AccessoryPosition[], 'other'),
    })),
  };
  const history: SetupHistoryEntry[] = [];
  for (const h of arr(raw.history)) {
    const base = { id: str(h.id) || newId(), at: str(h.at) };
    if (h.type === 'created') history.push({ ...base, type: 'created', lead: parseLead(h.lead) });
    else if (h.type === 'lead-change')
      history.push({ ...base, type: 'lead-change', before: parseLead(h.before), after: parseLead(h.after), reason: str(h.reason) });
    else if (h.type === 'evaluation')
      history.push({
        ...base,
        type: 'evaluation',
        verdict: pick(h.verdict, ['happy', 'not-happy'] as const, 'not-happy'),
        feel: (Array.isArray(h.feel) ? h.feel : []).filter((f): f is TrimFeel => typeof f === 'string' && f in FEEL_LABEL),
        site: str(h.site),
        notes: str(h.notes),
        nextChange: str(h.nextChange),
        lead: parseLead(h.lead),
      });
  }
  return {
    id,
    version: 1,
    name: str(raw.name, 'Untitled setup'),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
    config,
    lead: parseLead(raw.lead),
    history,
    notes: str(raw.notes),
  };
}

// ----- operations ---------------------------------------------------------------

export function changeLead(setup: DiveSetup, after: LeadPlacement[], reason: string): DiveSetup {
  const now = new Date().toISOString();
  const clean = after.filter((p) => p.kg > 0);
  return {
    ...setup,
    lead: clean,
    updatedAt: now,
    history: [...setup.history, { id: newId(), type: 'lead-change', at: now, before: setup.lead, after: clean, reason: reason.trim() }],
  };
}

export function logEvaluation(
  setup: DiveSetup,
  entry: { verdict: Verdict; feel: TrimFeel[]; site: string; notes: string; nextChange: string },
): DiveSetup {
  const now = new Date().toISOString();
  return {
    ...setup,
    updatedAt: now,
    history: [
      ...setup.history,
      {
        id: newId(),
        type: 'evaluation',
        at: now,
        verdict: entry.verdict,
        feel: entry.feel,
        site: entry.site.trim(),
        notes: entry.notes.trim(),
        nextChange: entry.verdict === 'happy' ? '' : entry.nextChange.trim(),
        lead: setup.lead,
      },
    ],
  };
}
