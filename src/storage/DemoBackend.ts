import type { FileBackend, FileInfo, FileUpdate, FolderKey } from './FileBackend';

interface StoredFile extends FileInfo {
  folder: FolderKey;
  content: string;
}

const KEY = 'ccr-demo-files';

/**
 * Stores everything in the browser's localStorage. Used for the "Try without
 * Google" demo mode and in tests; nothing leaves the browser.
 */
export class DemoBackend implements FileBackend {
  readonly kind = 'demo' as const;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'>;

  constructor(storage: Pick<Storage, 'getItem' | 'setItem'> = window.localStorage) {
    this.storage = storage;
  }

  private load(): StoredFile[] {
    try {
      return JSON.parse(this.storage.getItem(KEY) ?? '[]') as StoredFile[];
    } catch {
      return [];
    }
  }

  private save(files: StoredFile[]) {
    this.storage.setItem(KEY, JSON.stringify(files));
  }

  private info({ folder: _f, content: _c, ...info }: StoredFile): FileInfo {
    return info;
  }

  async init(): Promise<void> {}

  async listFiles(folder: FolderKey): Promise<FileInfo[]> {
    const files = this.load()
      .filter((f) => f.folder === folder)
      .map((f) => this.info(f));
    files.sort((a, b) => a.name.localeCompare(b.name));
    if (folder === 'sessions') files.reverse();
    return files;
  }

  async findFile(folder: FolderKey, name: string): Promise<FileInfo | null> {
    const f = this.load().find((x) => x.folder === folder && x.name === name);
    return f ? this.info(f) : null;
  }

  async readText(file: Pick<FileInfo, 'id'>): Promise<string> {
    const f = this.load().find((x) => x.id === file.id);
    if (!f) throw new Error('File not found');
    return f.content;
  }

  async createFile(
    folder: FolderKey,
    name: string,
    content: string,
    mimeType: string,
    appProperties?: Record<string, string>,
  ): Promise<FileInfo> {
    const file: StoredFile = {
      id: `demo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      mimeType,
      modifiedTime: new Date().toISOString(),
      appProperties,
      folder,
      content,
    };
    this.save([...this.load(), file]);
    return this.info(file);
  }

  async updateFile(id: string, update: FileUpdate): Promise<FileInfo> {
    const files = this.load();
    const f = files.find((x) => x.id === id);
    if (!f) throw new Error('File not found');
    if (update.name !== undefined) f.name = update.name;
    if (update.content !== undefined) f.content = update.content;
    if (update.appProperties !== undefined) f.appProperties = { ...f.appProperties, ...update.appProperties };
    f.modifiedTime = new Date().toISOString();
    this.save(files);
    return this.info(f);
  }

  async trashFile(id: string): Promise<void> {
    this.save(this.load().filter((f) => f.id !== id));
  }

  folderUrl(): string | null {
    return null;
  }

  async userName(): Promise<string> {
    return 'Demo user';
  }

  /** Raw content, so demo users can see what would be written to Drive. */
  rawContent(id: string): string | null {
    return this.load().find((f) => f.id === id)?.content ?? null;
  }
}
