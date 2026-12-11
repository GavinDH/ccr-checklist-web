import { checklistFileName, DEFAULT_CHECKLISTS, parseChecklistJson, serializeChecklist } from '../lib/checklists';
import { parseSession, serializeSession, sessionFileName, sessionMetadata, summaryFromMetadata } from '../lib/sessionFile';
import { parseSettings, serializeSettings } from '../lib/settings';
import type { AppSettings, ChecklistDefinition, ChecklistFile, ChecklistSession, SessionSummary } from '../lib/types';
import type { FileBackend } from './FileBackend';
import { README_CONTENT, README_NAME, SETTINGS_NAME } from './starterContent';

const MARKDOWN_MIME = 'text/markdown';
const JSON_MIME = 'application/json';

/** All app logic on top of a FileBackend (Google Drive or demo storage). */
export class ChecklistStore {
  readonly backend: FileBackend;
  private settingsFileId: string | null = null;

  constructor(backend: FileBackend) {
    this.backend = backend;
  }

  /** Creates folders and starter files (README, settings, default checklist) when missing. */
  async init(): Promise<void> {
    await this.backend.init();
    const [readme, settings] = await Promise.all([
      this.backend.findFile('root', README_NAME),
      this.backend.findFile('root', SETTINGS_NAME),
    ]);
    if (!readme) await this.backend.createFile('root', README_NAME, README_CONTENT, MARKDOWN_MIME);
    if (settings) {
      this.settingsFileId = settings.id;
      return;
    }
    // Brand-new folder: write default settings and the bundled checklist(s).
    // Seeding only happens once, so deleting the default checklist sticks.
    this.settingsFileId = (
      await this.backend.createFile('root', SETTINGS_NAME, serializeSettings(parseSettings(null).settings), JSON_MIME)
    ).id;
    const existing = await this.backend.listFiles('checklists');
    for (const checklist of DEFAULT_CHECKLISTS) {
      const name = checklistFileName(checklist);
      if (!existing.some((f) => f.name === name)) {
        await this.backend.createFile('checklists', name, serializeChecklist(checklist), JSON_MIME);
      }
    }
  }

  // ----- settings -----------------------------------------------------------

  async loadSettings(): Promise<{ settings: AppSettings; error?: string }> {
    if (!this.settingsFileId) return parseSettings(null);
    return parseSettings(await this.backend.readText({ id: this.settingsFileId, mimeType: JSON_MIME }));
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const content = serializeSettings(settings);
    if (this.settingsFileId) {
      await this.backend.updateFile(this.settingsFileId, { content }, JSON_MIME);
    } else {
      this.settingsFileId = (await this.backend.createFile('root', SETTINGS_NAME, content, JSON_MIME)).id;
    }
  }

  // ----- checklists ---------------------------------------------------------

  async listChecklists(): Promise<ChecklistFile[]> {
    const files = (await this.backend.listFiles('checklists')).filter((f) => /\.json$/i.test(f.name));
    const result = await Promise.all(
      files.map(async (file): Promise<ChecklistFile> => {
        const entry: ChecklistFile = {
          id: file.id,
          fileName: file.name,
          modifiedTime: file.modifiedTime,
          webViewLink: file.webViewLink,
          checklist: null,
        };
        try {
          entry.checklist = parseChecklistJson(await this.backend.readText(file), file.name.replace(/\.json$/i, ''));
        } catch (e) {
          entry.error = (e as Error).message;
        }
        return entry;
      }),
    );
    // Two files may declare the same checklist id; keep the first, report the rest.
    const seen = new Set<string>();
    for (const entry of result) {
      if (!entry.checklist) continue;
      if (seen.has(entry.checklist.id)) {
        entry.error = `Duplicate checklist id "${entry.checklist.id}" — this file is ignored.`;
        entry.checklist = null;
      } else {
        seen.add(entry.checklist.id);
      }
    }
    return result.sort((a, b) =>
      (a.checklist?.name ?? a.fileName).localeCompare(b.checklist?.name ?? b.fileName),
    );
  }

  /** Creates or updates a checklist file. Returns the file id. */
  async saveChecklist(fileId: string | null, checklist: ChecklistDefinition): Promise<string> {
    const content = serializeChecklist(checklist);
    const name = checklistFileName(checklist);
    const clash = (await this.listChecklists()).find((f) => f.checklist?.id === checklist.id && f.id !== fileId);
    if (clash) throw new Error(`Another checklist already uses the id "${checklist.id}" (${clash.fileName}).`);
    if (fileId) {
      await this.backend.updateFile(fileId, { name, content }, JSON_MIME);
      return fileId;
    }
    return (await this.backend.createFile('checklists', name, content, JSON_MIME)).id;
  }

  async deleteChecklist(fileId: string): Promise<void> {
    await this.backend.trashFile(fileId);
  }

  // ----- sessions -----------------------------------------------------------

  async listSessions(): Promise<SessionSummary[]> {
    const files = await this.backend.listFiles('sessions');
    return files
      .filter((f) => /\.md$/i.test(f.name))
      .map((f) => summaryFromMetadata(f.id, f.name, f.appProperties))
      .sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
  }

  async loadSession(id: string): Promise<ChecklistSession> {
    return parseSession(await this.backend.readText({ id, mimeType: MARKDOWN_MIME }), id);
  }

  /** Writes the session file (creating it on first save). The file name follows the status. */
  async saveSession(session: ChecklistSession): Promise<ChecklistSession> {
    const content = serializeSession(session);
    const name = sessionFileName(session);
    const appProperties = sessionMetadata(session);
    if (session.id) {
      await this.backend.updateFile(session.id, { name, content, appProperties }, MARKDOWN_MIME);
      return session;
    }
    const created = await this.backend.createFile('sessions', name, content, MARKDOWN_MIME, appProperties);
    return { ...session, id: created.id };
  }

  async deleteSession(id: string): Promise<void> {
    await this.backend.trashFile(id);
  }

  /** "Remove all previous checklists" — moves every session file to the trash. */
  async deleteAllSessions(): Promise<number> {
    const files = await this.backend.listFiles('sessions');
    for (const f of files) await this.backend.trashFile(f.id);
    return files.length;
  }
}
