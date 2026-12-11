import { parseRun, runFileName, runMetadata, serializeRun, summaryFromMetadata } from '../lib/runFormat';
import { parseSettings, serializeSettings } from '../lib/settings';
import { parseJsonTemplate, parseMarkdownTemplate, stripExtension } from '../lib/templateFormat';
import type { AppSettings, ChecklistRun, RunSummary, TemplateFile } from '../lib/types';
import { GOOGLE_DOC_MIME, type FileBackend, type FileInfo } from './FileBackend';
import {
  EXAMPLE_TEMPLATE,
  EXAMPLE_TEMPLATE_NAME,
  README_CONTENT,
  README_NAME,
  SETTINGS_NAME,
} from './starterContent';

const MARKDOWN_MIME = 'text/markdown';
const JSON_MIME = 'application/json';

function templateFormat(file: FileInfo): TemplateFile['format'] | null {
  if (file.mimeType === GOOGLE_DOC_MIME) return 'gdoc';
  if (/\.json$/i.test(file.name)) return 'json';
  if (/\.(md|markdown|txt)$/i.test(file.name) || file.mimeType.startsWith('text/')) return 'markdown';
  return null;
}

/** All app logic on top of a FileBackend (Google Drive or demo storage). */
export class ChecklistStore {
  readonly backend: FileBackend;
  private settingsFileId: string | null = null;

  constructor(backend: FileBackend) {
    this.backend = backend;
  }

  /** Creates folders and starter files (README, settings, example) when missing. */
  async init(): Promise<void> {
    await this.backend.init();
    const [readme, settings, templates] = await Promise.all([
      this.backend.findFile('root', README_NAME),
      this.backend.findFile('root', SETTINGS_NAME),
      this.backend.listFiles('templates'),
    ]);
    if (!readme) await this.backend.createFile('root', README_NAME, README_CONTENT, MARKDOWN_MIME);
    if (!settings) {
      const created = await this.backend.createFile(
        'root',
        SETTINGS_NAME,
        serializeSettings(parseSettings(null).settings),
        JSON_MIME,
      );
      this.settingsFileId = created.id;
    } else {
      this.settingsFileId = settings.id;
    }
    if (templates.length === 0 && !settings) {
      // Only seed the example on a brand-new folder, so deleting it sticks.
      await this.backend.createFile('templates', EXAMPLE_TEMPLATE_NAME, EXAMPLE_TEMPLATE, MARKDOWN_MIME);
    }
  }

  // ----- settings -----------------------------------------------------------

  async loadSettings(): Promise<{ settings: AppSettings; error?: string }> {
    if (!this.settingsFileId) return parseSettings(null);
    const text = await this.backend.readText({ id: this.settingsFileId, mimeType: JSON_MIME });
    return parseSettings(text);
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const content = serializeSettings(settings);
    if (this.settingsFileId) {
      await this.backend.updateFile(this.settingsFileId, { content }, JSON_MIME);
    } else {
      this.settingsFileId = (await this.backend.createFile('root', SETTINGS_NAME, content, JSON_MIME)).id;
    }
  }

  // ----- templates ----------------------------------------------------------

  async listTemplates(): Promise<TemplateFile[]> {
    const files = await this.backend.listFiles('templates');
    const result = await Promise.all(
      files.map(async (file): Promise<TemplateFile | null> => {
        const format = templateFormat(file);
        if (!format) return null;
        const base: TemplateFile = {
          id: file.id,
          fileName: file.name,
          format,
          modifiedTime: file.modifiedTime,
          webViewLink: file.webViewLink,
          template: null,
        };
        try {
          const text = await this.backend.readText(file);
          const fallback = stripExtension(file.name);
          base.template = format === 'json' ? parseJsonTemplate(text, fallback) : parseMarkdownTemplate(text, fallback);
        } catch (e) {
          base.error = (e as Error).message;
        }
        return base;
      }),
    );
    return result.filter((t): t is TemplateFile => t !== null);
  }

  async readTemplateSource(id: string, format: TemplateFile['format']): Promise<string> {
    return this.backend.readText({ id, mimeType: format === 'gdoc' ? GOOGLE_DOC_MIME : MARKDOWN_MIME });
  }

  /** Creates or updates a template file. Returns the file id. */
  async saveTemplate(id: string | null, fileName: string, content: string): Promise<string> {
    const mime = /\.json$/i.test(fileName) ? JSON_MIME : MARKDOWN_MIME;
    if (id) {
      await this.backend.updateFile(id, { name: fileName, content }, mime);
      return id;
    }
    const existing = await this.backend.findFile('templates', fileName);
    if (existing) throw new Error(`A template named "${fileName}" already exists.`);
    return (await this.backend.createFile('templates', fileName, content, mime)).id;
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.backend.trashFile(id);
  }

  // ----- runs ---------------------------------------------------------------

  async listRuns(): Promise<RunSummary[]> {
    const files = await this.backend.listFiles('runs');
    return files
      .filter((f) => /\.md$/i.test(f.name))
      .map((f) => summaryFromMetadata(f.id, f.name, f.appProperties, f.webViewLink))
      .sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  }

  async loadRun(id: string): Promise<ChecklistRun> {
    const text = await this.backend.readText({ id, mimeType: MARKDOWN_MIME });
    return parseRun(text, id);
  }

  /** Writes the run file (creating it on first save). File name follows the status. */
  async saveRun(run: ChecklistRun, settings: AppSettings): Promise<ChecklistRun> {
    const content = serializeRun(run, settings);
    const name = runFileName(run);
    const appProperties = runMetadata(run, settings);
    if (run.id) {
      await this.backend.updateFile(run.id, { name, content, appProperties }, MARKDOWN_MIME);
      return run;
    }
    const created = await this.backend.createFile('runs', name, content, MARKDOWN_MIME, appProperties);
    return { ...run, id: created.id };
  }

  async deleteRun(id: string): Promise<void> {
    await this.backend.trashFile(id);
  }
}
