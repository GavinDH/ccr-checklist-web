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
    try {
      this.storage.setItem(KEY, JSON.stringify(files));
    } catch (e) {
      if (e instanceof Error && /quota/i.test(`${e.name} ${e.message}`)) {
        throw new Error(
          'Demo storage in this browser is full (photos take a lot of space). Delete old demo sessions, or sign in with Google Drive.',
        );
      }
      throw e;
    }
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

  /** Binary files are kept as base64 text in demo mode. */
  async createBinaryFile(folder: FolderKey, name: string, data: Blob, mimeType: string): Promise<FileInfo> {
    const bytes = new Uint8Array(await data.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return this.createFile(folder, name, btoa(binary), mimeType);
  }

  async readBlob(id: string): Promise<Blob> {
    const f = this.load().find((x) => x.id === id);
    if (!f) throw new Error('File not found');
    const binary = atob(f.content);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: f.mimeType });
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
