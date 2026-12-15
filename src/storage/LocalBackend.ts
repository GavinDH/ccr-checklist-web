import type { FileBackend, FileInfo, FileUpdate, FolderKey } from './FileBackend';

// Everything stays on this device, in the browser's IndexedDB: unlike
// localStorage (about 5 MB) it has room for photos. Files keep the same
// names and readable contents as files in a folder, so a backup is a folder's
// worth of ordinary files and a cloud backend can come back later.

interface StoredFile extends FileInfo {
  folder: FolderKey;
  /** Text files as text; photos as bytes. */
  text?: string;
  bytes?: ArrayBuffer;
}

const DB_NAME = 'ccr-checklist';
const STORE = 'files';
/** Where the old demo mode kept its files (moved over once). */
const LEGACY_KEY = 'ccr-demo-files';

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('Storage error'));
  });
}

function storageError(e: unknown): Error {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'QuotaExceededError') {
    return new Error('This device has no room left for the app. Delete old sessions or photos, or make a backup and clear space.');
  }
  return e instanceof Error ? e : new Error(String(e));
}

export class LocalBackend implements FileBackend {
  readonly kind = 'local' as const;
  private db: IDBDatabase | null = null;

  async init(): Promise<void> {
    if (this.db) return;
    this.db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () => {
        const store = open.result.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('folder', 'folder');
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error ?? new Error('The app could not open its storage on this device.'));
      open.onblocked = () => reject(new Error('Close other tabs with this app open, then reload.'));
    });
    // Let a newer version of the app (in another tab) upgrade the storage.
    this.db.onversionchange = () => {
      this.db?.close();
      this.db = null;
    };
    // Ask the browser not to clear the data when space runs low (granted
    // straight away for an app on the home screen).
    void navigator.storage?.persist?.().catch(() => undefined);
    await this.migrateLegacy();
  }

  private tx(mode: IDBTransactionMode) {
    if (!this.db) throw new Error('Storage is not open yet.');
    return this.db.transaction(STORE, mode).objectStore(STORE);
  }

  private async all(): Promise<StoredFile[]> {
    return request(this.tx('readonly').getAll() as IDBRequest<StoredFile[]>);
  }

  private async get(id: string): Promise<StoredFile> {
    const f = (await request(this.tx('readonly').get(id))) as StoredFile | undefined;
    if (!f) throw new Error('File not found');
    return f;
  }

  private async put(file: StoredFile): Promise<void> {
    try {
      await request(this.tx('readwrite').put(file));
    } catch (e) {
      throw storageError(e);
    }
  }

  private info({ folder: _f, text: _t, bytes: _b, ...info }: StoredFile): FileInfo {
    return info;
  }

  private newId() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  async listFiles(folder: FolderKey): Promise<FileInfo[]> {
    const files = ((await request(this.tx('readonly').index('folder').getAll(folder))) as StoredFile[]).map((f) => this.info(f));
    files.sort((a, b) => a.name.localeCompare(b.name));
    if (folder === 'sessions') files.reverse();
    return files;
  }

  async findFile(folder: FolderKey, name: string): Promise<FileInfo | null> {
    const files = (await request(this.tx('readonly').index('folder').getAll(folder))) as StoredFile[];
    const f = files.find((x) => x.name === name);
    return f ? this.info(f) : null;
  }

  async readText(file: Pick<FileInfo, 'id'>): Promise<string> {
    const f = await this.get(file.id);
    return f.text ?? (f.bytes ? new TextDecoder().decode(f.bytes) : '');
  }

  async createFile(
    folder: FolderKey,
    name: string,
    content: string,
    mimeType: string,
    appProperties?: Record<string, string>,
  ): Promise<FileInfo> {
    const file: StoredFile = { id: this.newId(), name, mimeType, modifiedTime: new Date().toISOString(), appProperties, folder, text: content };
    await this.put(file);
    return this.info(file);
  }

  async updateFile(id: string, update: FileUpdate): Promise<FileInfo> {
    const f = await this.get(id);
    if (update.name !== undefined) f.name = update.name;
    if (update.content !== undefined) f.text = update.content;
    if (update.appProperties !== undefined) f.appProperties = { ...f.appProperties, ...update.appProperties };
    f.modifiedTime = new Date().toISOString();
    await this.put(f);
    return this.info(f);
  }

  async createBinaryFile(folder: FolderKey, name: string, data: Blob, mimeType: string): Promise<FileInfo> {
    const file: StoredFile = {
      id: this.newId(),
      name,
      mimeType,
      modifiedTime: new Date().toISOString(),
      folder,
      bytes: await data.arrayBuffer(),
    };
    await this.put(file);
    return this.info(file);
  }

  async readBlob(id: string): Promise<Blob> {
    const f = await this.get(id);
    return new Blob([f.bytes ?? f.text ?? ''], { type: f.mimeType });
  }

  async trashFile(id: string): Promise<void> {
    await request(this.tx('readwrite').delete(id));
  }

  // ----- backup ----------------------------------------------------------------

  /** Every file, for a backup: text as text, photos as base64. */
  async exportAll(): Promise<BackupFile[]> {
    return (await this.all()).map((f) => ({
      folder: f.folder,
      name: f.name,
      mimeType: f.mimeType,
      modifiedTime: f.modifiedTime,
      ...(f.appProperties ? { appProperties: f.appProperties } : {}),
      ...(f.bytes ? { base64: toBase64(new Uint8Array(f.bytes)) } : { text: f.text ?? '' }),
    }));
  }

  /** Replaces everything on this device with the files of a backup. */
  async replaceAll(files: BackupFile[]): Promise<void> {
    const store = this.tx('readwrite');
    await request(store.clear());
    for (const f of files) {
      await this.put({
        id: this.newId(),
        folder: f.folder,
        name: f.name,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime,
        appProperties: f.appProperties,
        ...(f.base64 !== undefined ? { bytes: fromBase64(f.base64).buffer as ArrayBuffer } : { text: f.text ?? '' }),
      });
    }
  }

  /** Space used and available, if the browser tells. */
  async usage(): Promise<{ used: number; quota: number; persisted: boolean } | null> {
    const est = await navigator.storage?.estimate?.().catch(() => null);
    if (!est) return null;
    const persisted = (await navigator.storage?.persisted?.().catch(() => false)) ?? false;
    return { used: est.usage ?? 0, quota: est.quota ?? 0, persisted };
  }

  /** Moves the files of the old demo mode (localStorage) into this storage, once. */
  private async migrateLegacy() {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return;
    try {
      if ((await this.all()).length === 0) {
        const old = JSON.parse(raw) as (FileInfo & { folder: FolderKey; content: string })[];
        await this.replaceAll(
          old.map((f) => ({
            folder: f.folder,
            name: f.name,
            mimeType: f.mimeType,
            modifiedTime: f.modifiedTime,
            appProperties: f.appProperties,
            // The demo kept photos as base64 text.
            ...(f.mimeType.startsWith('image/') ? { base64: f.content } : { text: f.content }),
          })),
        );
      }
      localStorage.removeItem(LEGACY_KEY);
    } catch (e) {
      console.error('Could not move the old demo data', e);
    }
  }
}

/** One file in a backup (see `exportAll`). */
export interface BackupFile {
  folder: FolderKey;
  name: string;
  mimeType: string;
  modifiedTime: string;
  appProperties?: Record<string, string>;
  text?: string;
  base64?: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
