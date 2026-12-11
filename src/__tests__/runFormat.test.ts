import { describe, expect, it } from 'vitest';
import {
  cutBytes,
  newRun,
  parseRun,
  runFileName,
  runMetadata,
  runProgress,
  serializeRun,
  summaryFromMetadata,
} from '../lib/runFormat';
import { parseMarkdownTemplate } from '../lib/templateFormat';
import { DEFAULT_SETTINGS } from '../lib/types';

const template = parseMarkdownTemplate('# Check\n## A\n- First (required)\n- Second\n## B\n- Third\n');

function sampleRun() {
  const run = newRun({
    template,
    templateId: 'tpl1',
    templateName: 'Check.md',
    operator: 'Alex',
    title: 'Check / site 7',
    now: new Date(2026, 11, 11, 14, 30),
  });
  const [first, second] = template.sections[0].items;
  run.items[first.id] = { status: 'done', comment: 'all good', updatedAt: run.startedAt, updatedBy: 'Alex' };
  run.items[second.id] = { status: 'failed', comment: 'broken | needs fix', updatedAt: run.startedAt, updatedBy: 'Alex' };
  run.id = 'file123';
  return run;
}

describe('run files', () => {
  it('creates a pending entry for every item', () => {
    const run = newRun({ template, templateId: 't', templateName: 'n', operator: '' });
    expect(Object.values(run.items).every((i) => i.status === 'pending')).toBe(true);
    expect(Object.keys(run.items)).toHaveLength(3);
  });

  it('builds a sortable, safe file name containing the status', () => {
    const run = sampleRun();
    expect(runFileName(run)).toBe('2026-12-11 1430 - Check site 7 - IN PROGRESS.md');
    expect(runFileName({ ...run, status: 'completed' })).toMatch(/- COMPLETED\.md$/);
  });

  it('writes human-readable markdown and reads the data back', () => {
    const run = sampleRun();
    const md = serializeRun(run, DEFAULT_SETTINGS);
    expect(md).toContain('# Check / site 7');
    expect(md).toContain('| Status | 🟡 IN PROGRESS |');
    expect(md).toContain('| Operator | Alex |');
    expect(md).toContain('- [x] ✅ **DONE** — First *(required)*');
    expect(md).toContain('- [x] ❌ **FAILED** — Second');
    expect(md).toContain('> 💬 broken | needs fix');
    expect(md).toContain('- [ ] ⬜ **PENDING** — Third');
    expect(parseRun(md, 'other-id')).toEqual({ ...run, id: 'other-id' });
  });

  it('computes progress', () => {
    const p = runProgress(sampleRun(), DEFAULT_SETTINGS);
    expect(p).toMatchObject({ total: 3, pending: 1, ok: 1, problem: 1, requiredPending: 0 });
  });

  it('keeps Drive appProperties within 124 bytes and derives summaries', () => {
    const run = { ...sampleRun(), title: '✅'.repeat(100) };
    const props = runMetadata(run, DEFAULT_SETTINGS);
    for (const [k, v] of Object.entries(props)) {
      expect(new TextEncoder().encode(k + v).length).toBeLessThanOrEqual(124);
    }
    const s = summaryFromMetadata('id', runFileName(run), props);
    expect(s.status).toBe('in_progress');
    expect(s.operator).toBe('Alex');
  });

  it('derives a summary from the file name when metadata is missing', () => {
    const s = summaryFromMetadata('id', '2026-01-02 0905 - Hand made - COMPLETED.md', undefined);
    expect(s).toMatchObject({ title: 'Hand made', status: 'completed' });
    expect(new Date(s.startedAt).getHours()).toBe(9);
  });

  it('cuts strings on character boundaries', () => {
    expect(cutBytes('ééé', 5)).toBe('éé');
  });

  it('rejects files without an app data block', () => {
    expect(() => parseRun('# just text', 'x')).toThrow(/no app data/);
  });
});
