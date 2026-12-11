import { describe, expect, it } from 'vitest';
import { countItems, parseJsonTemplate, parseMarkdownTemplate, templateToMarkdown } from '../lib/templateFormat';
import { EXAMPLE_TEMPLATE } from '../storage/starterContent';

describe('parseMarkdownTemplate', () => {
  it('parses title, description, sections, items, required flags and details', () => {
    const t = parseMarkdownTemplate(`# Pre-flight
Before every flight.

## Exterior
- [ ] Walk-around done (required)
  Check for damage.
  Look at the tyres.
- Fuel checked

## Cabin
1. Seats locked
2. Doors closed (Required)
`);
    expect(t.title).toBe('Pre-flight');
    expect(t.description).toBe('Before every flight.');
    expect(t.sections.map((s) => s.title)).toEqual(['Exterior', 'Cabin']);
    expect(t.sections[0].items[0]).toMatchObject({
      text: 'Walk-around done',
      required: true,
      details: 'Check for damage.\nLook at the tyres.',
    });
    expect(t.sections[0].items[1]).toMatchObject({ text: 'Fuel checked', required: false });
    expect(t.sections[1].items.map((i) => i.text)).toEqual(['Seats locked', 'Doors closed']);
    expect(t.sections[1].items[1].required).toBe(true);
  });

  it('puts items without a section into an unnamed section and falls back to the file name', () => {
    const t = parseMarkdownTemplate('- one\n- two\n', 'My file');
    expect(t.title).toBe('My file');
    expect(t.sections).toHaveLength(1);
    expect(t.sections[0].title).toBe('');
    expect(countItems(t)).toBe(2);
  });

  it('handles Google Docs markdown export escaping', () => {
    const t = parseMarkdownTemplate('# Daily \\- check\n\n## **Start**\n\n* Check A\\.B\n* Check \\(x\\)\n');
    expect(t.title).toBe('Daily - check');
    expect(t.sections[0].title).toBe('Start');
    expect(t.sections[0].items.map((i) => i.text)).toEqual(['Check A.B', 'Check (x)']);
  });

  it('generates unique, stable ids', () => {
    const md = '# T\n## S\n- Same\n- Same\n';
    const a = parseMarkdownTemplate(md);
    const b = parseMarkdownTemplate(md);
    const ids = a.sections[0].items.map((i) => i.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toEqual(b.sections[0].items.map((i) => i.id));
  });

  it('skips YAML front matter', () => {
    const t = parseMarkdownTemplate('---\nfoo: bar\n---\n# Title\n- item\n');
    expect(t.title).toBe('Title');
    expect(countItems(t)).toBe(1);
  });

  it('parses the bundled example template', () => {
    const t = parseMarkdownTemplate(EXAMPLE_TEMPLATE);
    expect(t.title).toBe('Daily check');
    expect(t.sections).toHaveLength(3);
    expect(countItems(t)).toBe(8);
  });

  it('round-trips through templateToMarkdown', () => {
    const t = parseMarkdownTemplate(EXAMPLE_TEMPLATE);
    const again = parseMarkdownTemplate(templateToMarkdown(t));
    expect(again).toEqual(t);
  });
});

describe('parseJsonTemplate', () => {
  it('accepts sections and plain string items', () => {
    const t = parseJsonTemplate(
      JSON.stringify({ title: 'J', sections: [{ title: 'S', items: ['a', { text: 'b', required: true }] }] }),
    );
    expect(t.title).toBe('J');
    expect(t.sections[0].items.map((i) => [i.text, i.required])).toEqual([
      ['a', false],
      ['b', true],
    ]);
  });
});
