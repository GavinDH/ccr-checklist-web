/** The places the app reads from / writes to inside the root folder. */
export type FolderKey = 'root' | 'checklists' | 'sessions' | 'setups' | 'photos';

export interface FileInfo {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  appProperties?: Record<string, string>;
  webViewLink?: string;
}

export interface FileUpdate {
  name?: string;
  content?: string;
  appProperties?: Record<string, string>;
}

/**
 * Minimal file-system abstraction: the app keeps readable files (Markdown,
 * JSON, photos) in a few folders. Implemented on this device (IndexedDB) and
 * in memory for tests; a cloud backend (the app once used Google Drive, see
 * commit a9c9aa6) can implement it again.
 */
export interface FileBackend {
  readonly kind: 'local' | 'memory';
  /** Makes sure the root folder and its sub-folders exist. */
  init(): Promise<void>;
  listFiles(folder: FolderKey): Promise<FileInfo[]>;
  findFile(folder: FolderKey, name: string): Promise<FileInfo | null>;
  readText(file: Pick<FileInfo, 'id' | 'mimeType'>): Promise<string>;
  createFile(
    folder: FolderKey,
    name: string,
    content: string,
    mimeType: string,
    appProperties?: Record<string, string>,
  ): Promise<FileInfo>;
  updateFile(id: string, update: FileUpdate, mimeType: string): Promise<FileInfo>;
  /** Uploads binary content such as a photo. */
  createBinaryFile(folder: FolderKey, name: string, data: Blob, mimeType: string): Promise<FileInfo>;
  readBlob(id: string): Promise<Blob>;
  trashFile(id: string): Promise<void>;
}
