import type { ChecklistTemplate, TemplateItem, TemplateSection } from './types';

/*
 * Checklist templates are plain Markdown so they can be written by hand in
 * Google Drive (as a .md/.txt file or as a Google Doc):
 *
 *   # Title of the checklist
 *   Optional description text.
 *
 *   ## Section name
 *   - First item
 *   - Second item (required)
 *     Indented lines below an item are shown as details/help text.
 *
 * Rules:
 *   - The first `#` heading is the title (falls back to the file name).
 *   - Text between the title and the first section/item is the description.
 *   - `##` (or deeper) headings start a section. Items before any section go
 *     into an unnamed section.
 *   - List items (`-`, `*`, `+`, `1.`) are checklist items; a leading
 *     `[ ]` / `[x]` checkbox is ignored.
 *   - `(required)` anywhere in an item marks it as required.
 *   - Indented lines (or `>` quotes) right after an item are its details.
 *
 * JSON templates with the same shape as `ChecklistTemplate` are accepted too
 * (sections/items may omit ids, details and required).
 */

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_ITEM = /^(\s*)(?:[-*+•]|\d+[.)])\s+(.*)$/;
const CHECKBOX = /^\[[ xX]?\]\s*/;
const REQUIRED = /\s*\((?:required|verplicht)\)\s*/i;

/** Removes Markdown escaping (Google Docs' export escapes a lot) and simple emphasis. */
export function cleanInline(text: string): string {
  return text
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .trim();
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'x'
  );
}

export function parseMarkdownTemplate(markdown: string, fallbackTitle = 'Untitled checklist'): ChecklistTemplate {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  let title = '';
  const description: string[] = [];
  const sections: TemplateSection[] = [];
  let current: TemplateSection | null = null;
  let lastItem: TemplateItem | null = null;
  let lastItemIndent = 0;
  let inFrontMatter = false;

  const ensureSection = (): TemplateSection => {
    if (!current) {
      current = { id: '', title: '', items: [] };
      sections.push(current);
    }
    return current;
  };

  lines.forEach((raw, index) => {
    // Skip optional YAML front matter at the very top.
    if (index === 0 && raw.trim() === '---') {
      inFrontMatter = true;
      return;
    }
    if (inFrontMatter) {
      if (raw.trim() === '---') inFrontMatter = false;
      return;
    }

    const line = raw.replace(/\t/g, '    ');
    const trimmed = line.trim();

    if (trimmed === '') {
      return;
    }

    const heading = HEADING.exec(trimmed);
    if (heading && !/^\s{4,}/.test(line)) {
      const text = cleanInline(heading[2]);
      lastItem = null;
      if (heading[1].length === 1 && !title && sections.length === 0) {
        title = text;
      } else {
        current = { id: '', title: text, items: [] };
        sections.push(current);
      }
      return;
    }

    const indent = line.length - line.trimStart().length;
    const list = LIST_ITEM.exec(line);

    // Indented content directly after an item = details of that item.
    if (lastItem && (indent > lastItemIndent || trimmed.startsWith('>'))) {
      const detail = cleanInline(
        list ? `• ${list[2]}` : trimmed.replace(/^>\s?/, ''),
      );
      lastItem.details = lastItem.details ? `${lastItem.details}\n${detail}` : detail;
      return;
    }

    if (list) {
      let text = list[2].replace(CHECKBOX, '');
      const required = REQUIRED.test(text);
      text = cleanInline(text.replace(REQUIRED, ' '));
      if (!text) return;
      const item: TemplateItem = { id: '', text, details: '', required };
      ensureSection().items.push(item);
      lastItem = item;
      lastItemIndent = indent;
      return;
    }

    lastItem = null;
    if (sections.length === 0) {
      description.push(cleanInline(trimmed));
    }
  });

  return finalizeTemplate({
    title: title || fallbackTitle,
    description: description.join('\n'),
    sections: sections.filter((s) => s.items.length > 0 || s.title),
  });
}

/** Assigns stable, unique ids to sections and items. */
export function finalizeTemplate(template: ChecklistTemplate): ChecklistTemplate {
  const used = new Set<string>();
  const unique = (base: string) => {
    let id = base;
    let n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return id;
  };
  return {
    ...template,
    sections: template.sections.map((section, si) => {
      const sectionId = section.id || unique(`s${si + 1}-${slug(section.title || 'general')}`);
      used.add(sectionId);
      return {
        ...section,
        id: sectionId,
        items: section.items.map((item, ii) => ({
          ...item,
          details: item.details ?? '',
          required: Boolean(item.required),
          id: item.id || unique(`${sectionId}.${ii + 1}-${slug(item.text)}`),
        })),
      };
    }),
  };
}

export function parseJsonTemplate(json: string, fallbackTitle = 'Untitled checklist'): ChecklistTemplate {
  const data = JSON.parse(json) as Partial<ChecklistTemplate> & {
    items?: Array<Partial<TemplateItem> | string>;
  };
  const toItem = (it: Partial<TemplateItem> | string): TemplateItem =>
    typeof it === 'string'
      ? { id: '', text: it, details: '', required: false }
      : { id: it.id ?? '', text: String(it.text ?? ''), details: it.details ?? '', required: !!it.required };
  const sections: TemplateSection[] = Array.isArray(data.sections)
    ? data.sections.map((s) => ({
        id: s.id ?? '',
        title: String(s.title ?? ''),
        items: (s.items ?? []).map(toItem),
      }))
    : [];
  if (Array.isArray(data.items)) {
    sections.unshift({ id: '', title: '', items: data.items.map(toItem) });
  }
  return finalizeTemplate({
    title: data.title || fallbackTitle,
    description: data.description ?? '',
    sections,
  });
}

export function templateToMarkdown(template: ChecklistTemplate): string {
  const out: string[] = [`# ${template.title}`, ''];
  if (template.description) out.push(template.description, '');
  for (const section of template.sections) {
    if (section.title) out.push(`## ${section.title}`, '');
    for (const item of section.items) {
      out.push(`- ${item.text}${item.required ? ' (required)' : ''}`);
      for (const d of item.details.split('\n').filter(Boolean)) out.push(`  ${d}`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd() + '\n';
}

export function countItems(template: ChecklistTemplate): number {
  return template.sections.reduce((n, s) => n + s.items.length, 0);
}

export function stripExtension(name: string): string {
  return name.replace(/\.(md|markdown|txt|json)$/i, '');
}
