import { type FileBackend, type FileInfo, type FileUpdate, type FolderKey } from './FileBackend';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,mimeType,modifiedTime,appProperties,webViewLink';

export const SUBFOLDERS: Record<Exclude<FolderKey, 'root'>, string> = {
  checklists: 'Checklists',
  sessions: 'Sessions',
  setups: 'Setups',
  photos: 'Photos',
};

export class AuthExpiredError extends Error {
  constructor() {
    super('Your Google session has expired. Please reconnect.');
    this.name = 'AuthExpiredError';
  }
}

export class DriveApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'DriveApiError';
  }
}

/** Escapes a value for use inside a single-quoted Drive query string. */
function q(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Google Drive REST v3 backend. It uses the `drive.file` scope, so every query
 * only ever sees files and folders this app created. All calls go straight from the browser to
 * Google using the user's OAuth access token — there is no server.
 */
export class DriveBackend implements FileBackend {
  readonly kind = 'drive' as const;
  private folderIds: Partial<Record<FolderKey, string>> = {};
  private readonly getToken: () => string;
  private readonly rootFolderName: string;

  constructor(getToken: () => string, rootFolderName: string) {
    this.getToken = getToken;
    this.rootFolderName = rootFolderName;
  }

  private async request(url: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${this.getToken()}`, ...(init.headers ?? {}) },
    });
    if (res.status === 401) throw new AuthExpiredError();
    if (!res.ok) {
      let message = `${res.status} ${res.statusText}`;
      try {
        const body = (await res.json()) as { error?: { message?: string } };
        if (body.error?.message) message = body.error.message;
      } catch {
        /* not JSON */
      }
      throw new DriveApiError(res.status, `Google Drive: ${message}`);
    }
    return res;
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    return (await (await this.request(url, init)).json()) as T;
  }

  private async query(query: string, orderBy = 'name'): Promise<FileInfo[]> {
    const files: FileInfo[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q: query,
        fields: `nextPageToken,files(${FILE_FIELDS})`,
        pageSize: '1000',
        orderBy,
        spaces: 'drive',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const page = await this.json<{ files: FileInfo[]; nextPageToken?: string }>(`${API}/files?${params}`);
      files.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }

  private async findOrCreateFolder(name: string, parent: string): Promise<string> {
    const existing = await this.query(
      `name = '${q(name)}' and mimeType = '${FOLDER_MIME}' and '${q(parent)}' in parents and trashed = false`,
      'createdTime',
    );
    if (existing.length) return existing[0].id;
    const created = await this.json<FileInfo>(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
    });
    return created.id;
  }

  async init(): Promise<void> {
    const root = await this.findOrCreateFolder(this.rootFolderName, 'root');
    this.folderIds = {
      root,
      checklists: await this.findOrCreateFolder(SUBFOLDERS.checklists, root),
      sessions: await this.findOrCreateFolder(SUBFOLDERS.sessions, root),
      setups: await this.findOrCreateFolder(SUBFOLDERS.setups, root),
      photos: await this.findOrCreateFolder(SUBFOLDERS.photos, root),
    };
  }

  private folderId(folder: FolderKey): string {
    const id = this.folderIds[folder];
    if (!id) throw new Error('Drive storage is not initialised yet.');
    return id;
  }

  listFiles(folder: FolderKey): Promise<FileInfo[]> {
    return this.query(
      `'${this.folderId(folder)}' in parents and mimeType != '${FOLDER_MIME}' and trashed = false`,
      folder === 'sessions' ? 'name desc' : 'name',
    );
  }

  async findFile(folder: FolderKey, name: string): Promise<FileInfo | null> {
    const files = await this.query(
      `'${this.folderId(folder)}' in parents and name = '${q(name)}' and trashed = false`,
      'createdTime',
    );
    return files[0] ?? null;
  }

  async readText(file: Pick<FileInfo, 'id' | 'mimeType'>): Promise<string> {
    const res = await this.request(`${API}/files/${file.id}?alt=media`);
    return res.text();
  }

  private multipartBody(metadata: object, content: string, mimeType: string) {
    const boundary = `ccr-${Math.random().toString(36).slice(2)}`;
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
    return { body, contentType: `multipart/related; boundary=${boundary}` };
  }

  async createFile(
    folder: FolderKey,
    name: string,
    content: string,
    mimeType: string,
    appProperties?: Record<string, string>,
  ): Promise<FileInfo> {
    const { body, contentType } = this.multipartBody(
      { name, mimeType, parents: [this.folderId(folder)], appProperties },
      content,
      mimeType,
    );
    return this.json<FileInfo>(`${UPLOAD}/files?uploadType=multipart&fields=${FILE_FIELDS}`, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    });
  }

  async updateFile(id: string, update: FileUpdate, mimeType: string): Promise<FileInfo> {
    const metadata: Record<string, unknown> = {};
    if (update.name !== undefined) metadata.name = update.name;
    if (update.appProperties !== undefined) metadata.appProperties = update.appProperties;
    if (update.content === undefined) {
      return this.json<FileInfo>(`${API}/files/${id}?fields=${FILE_FIELDS}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metadata),
      });
    }
    const { body, contentType } = this.multipartBody(metadata, update.content, mimeType);
    return this.json<FileInfo>(`${UPLOAD}/files/${id}?uploadType=multipart&fields=${FILE_FIELDS}`, {
      method: 'PATCH',
      headers: { 'Content-Type': contentType },
      body,
    });
  }

  async createBinaryFile(folder: FolderKey, name: string, data: Blob, mimeType: string): Promise<FileInfo> {
    const boundary = `ccr-${Math.random().toString(36).slice(2)}`;
    const metadata = { name, mimeType, parents: [this.folderId(folder)] };
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      data,
      `\r\n--${boundary}--`,
    ]);
    return this.json<FileInfo>(`${UPLOAD}/files?uploadType=multipart&fields=${FILE_FIELDS}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  }

  async readBlob(id: string): Promise<Blob> {
    return (await this.request(`${API}/files/${id}?alt=media`)).blob();
  }

  async trashFile(id: string): Promise<void> {
    await this.request(`${API}/files/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
  }

  folderUrl(folder: FolderKey): string | null {
    const id = this.folderIds[folder];
    return id ? `https://drive.google.com/drive/folders/${id}` : null;
  }

  async userName(): Promise<string> {
    const about = await this.json<{ user?: { displayName?: string } }>(`${API}/about?fields=user(displayName)`);
    return about.user?.displayName ?? '';
  }
}
