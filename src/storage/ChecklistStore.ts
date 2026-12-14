import { checklistFileName, DEFAULT_CHECKLISTS, parseChecklistJson, serializeChecklist } from '../lib/checklists';
import { parseSession, photoFileName, serializeSession, sessionFileName, sessionMetadata, summaryFromMetadata } from '../lib/sessionFile';
import { parseSettings, serializeSettings } from '../lib/settings';
import {
  parseSetup,
  serializeSetup,
  setupFileName,
  setupSignature,
  summarize,
  type DiveSetup,
  type SetupSummary,
} from '../lib/setups';
import type {
  AppSettings,
  ChecklistDefinition,
  ChecklistFile,
  ChecklistItemDefinition,
  ChecklistSession,
  PhotoRef,
  SessionSummary,
} from '../lib/types';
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
    const { settings, error, legacyEnabled } = parseSettings(await this.backend.readText({ id: this.settingsFileId, mimeType: JSON_MIME }));
    if (!legacyEnabled) return { settings, error };
    // Older settings listed the enabled checklists: keep the others switched
    // off, and from now on new checklists are enabled.
    const ids = (await this.listChecklists()).flatMap((f) => (f.checklist ? [f.checklist.id] : []));
    const migrated = { ...settings, disabledChecklists: ids.filter((id) => !legacyEnabled.includes(id)) };
    await this.saveSettings(migrated);
    return { settings: migrated, error };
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

  /** Moves the session file and its photos to the trash. */
  async deleteSession(id: string): Promise<void> {
    try {
      const session = await this.loadSession(id);
      for (const photo of Object.values(session.photos ?? {}).flat()) {
        await this.backend.trashFile(photo.fileId).catch(() => undefined);
      }
    } catch {
      /* unreadable session: still delete the file itself */
    }
    await this.backend.trashFile(id);
  }

  /** "Remove all previous checklists" — moves every session file and photo to the trash. */
  async deleteAllSessions(): Promise<number> {
    const files = await this.backend.listFiles('sessions');
    for (const f of files) await this.backend.trashFile(f.id);
    for (const f of await this.backend.listFiles('photos')) await this.backend.trashFile(f.id);
    return files.length;
  }

  // ----- photos -------------------------------------------------------------

  /** Uploads a photo for one checklist item to the Photos folder. */
  async savePhoto(
    session: ChecklistSession,
    item: ChecklistItemDefinition,
    image: Blob,
    role: PhotoRef['role'],
    extra: Pick<PhotoRef, 'phase' | 'readValues'> = {},
    takenAt = new Date(),
  ): Promise<PhotoRef> {
    const fileName = photoFileName(session, item, role, takenAt);
    const file = await this.backend.createBinaryFile('photos', fileName, image, image.type || 'image/jpeg');
    const ref: PhotoRef = { fileId: file.id, fileName: file.name, takenAt: takenAt.toISOString(), role };
    if (extra.phase) ref.phase = extra.phase;
    if (extra.readValues?.length) ref.readValues = extra.readValues;
    if (file.webViewLink) ref.webViewLink = file.webViewLink;
    return ref;
  }

  photoBlob(fileId: string): Promise<Blob> {
    return this.backend.readBlob(fileId);
  }

  async deletePhoto(fileId: string): Promise<void> {
    await this.backend.trashFile(fileId);
  }

  // ----- setups (weighting & trim) ------------------------------------------

  async listSetups(): Promise<SetupSummary[]> {
    const files = (await this.backend.listFiles('setups')).filter((f) => /\.md$/i.test(f.name));
    const result = await Promise.all(
      files.map(async (file): Promise<SetupSummary> => {
        try {
          return summarize(parseSetup(await this.backend.readText(file), file.id));
        } catch (e) {
          return {
            id: file.id,
            name: file.name.replace(/\.md$/i, ''),
            status: 'untested',
            config: null,
            totals: { total: 0, left: 0, center: 0, right: 0 },
            lastEvaluatedAt: null,
            nextChange: null,
            updatedAt: file.modifiedTime,
            signature: `error:${file.id}`,
            error: (e as Error).message,
          };
        }
      }),
    );
    return result.sort((a, b) => a.name.localeCompare(b.name));
  }

  async loadSetup(id: string): Promise<DiveSetup> {
    return parseSetup(await this.backend.readText({ id, mimeType: MARKDOWN_MIME }), id);
  }

  /** Finds another setup with the same gear configuration or the same name. */
  async findDuplicateSetup(setup: Pick<DiveSetup, 'id' | 'name' | 'config'>): Promise<{ match: SetupSummary; reason: 'config' | 'name' } | null> {
    const signature = setupSignature(setup.config);
    const name = setup.name.trim().toLowerCase();
    for (const other of await this.listSetups()) {
      if (other.id === setup.id || other.error) continue;
      if (other.signature === signature) return { match: other, reason: 'config' };
      if (other.name.trim().toLowerCase() === name) return { match: other, reason: 'name' };
    }
    return null;
  }

  /** Creates or updates a setup file. Refuses a second page for the same configuration or name. */
  async saveSetup(setup: DiveSetup, opts: { checkDuplicates?: boolean } = {}): Promise<DiveSetup> {
    if (!setup.name.trim()) throw new Error('Give the setup a name.');
    if (opts.checkDuplicates !== false) {
      const dup = await this.findDuplicateSetup(setup);
      if (dup) {
        throw new DuplicateSetupError(dup.match, dup.reason);
      }
    }
    const content = serializeSetup(setup);
    const name = setupFileName(setup);
    if (setup.id) {
      await this.backend.updateFile(setup.id, { name, content }, MARKDOWN_MIME);
      return setup;
    }
    const created = await this.backend.createFile('setups', name, content, MARKDOWN_MIME);
    return { ...setup, id: created.id };
  }

  async deleteSetup(id: string): Promise<void> {
    await this.backend.trashFile(id);
  }
}

export class DuplicateSetupError extends Error {
  readonly match: SetupSummary;
  readonly reason: 'config' | 'name';
  constructor(match: SetupSummary, reason: 'config' | 'name') {
    super(
      reason === 'config'
        ? `"${match.name}" already has exactly this configuration. Each setup gets one page, so update that one instead (or change something that makes this setup different).`
        : `Another setup is already called "${match.name}". Pick a different name.`,
    );
    this.name = 'DuplicateSetupError';
    this.match = match;
    this.reason = reason;
  }
}
