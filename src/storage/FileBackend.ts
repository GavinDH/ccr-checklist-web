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
 * Minimal file-system abstraction. Implemented by Google Drive (the real
 * backend) and by localStorage (demo mode, no Google account needed).
 */
export interface FileBackend {
  readonly kind: 'drive' | 'demo';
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
  /** Link that opens a folder in the Drive web UI (null in demo mode). */
  folderUrl(folder: FolderKey): string | null;
  /** Information about the signed-in user. */
  userName(): Promise<string>;
}
