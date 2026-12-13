import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CHECKLISTS } from '../lib/checklists';
import { newSession } from '../lib/sessions';
import { ChecklistStore } from '../storage/ChecklistStore';
import { AuthExpiredError, DriveBackend } from '../storage/DriveBackend';

/**
 * A tiny in-memory imitation of the Drive v3 endpoints the app uses, so the
 * real DriveBackend request code (queries, multipart uploads, PATCH) is tested.
 */
interface FakeFile {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  content: string;
  /** Binary uploads keep their bytes as a latin1 string. */
  binary?: boolean;
  appProperties: Record<string, string>;
  modifiedTime: string;
  createdTime: number;
}

function fakeDrive() {
  const files = new Map<string, FakeFile>();
  let seq = 0;
  const requests: string[] = [];

  const matches = (f: FakeFile, q: string) =>
    q.split(' and ').every((clause) => {
      const unq = (s: string) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
      let m;
      if ((m = /^'(.*)' in parents$/.exec(clause))) return f.parents.includes(unq(m[1]));
      if ((m = /^name = '(.*)'$/.exec(clause))) return f.name === unq(m[1]);
      if ((m = /^mimeType = '(.*)'$/.exec(clause))) return f.mimeType === m[1];
      if ((m = /^mimeType != '(.*)'$/.exec(clause))) return f.mimeType !== m[1];
      if (clause === 'trashed = false') return !f.trashed;
      throw new Error(`unsupported clause ${clause}`);
    });

  const view = (f: FakeFile) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime,
    appProperties: f.appProperties,
    webViewLink: `https://drive.google.com/file/d/${f.id}/view`,
  });

  const parseMultipart = (body: string, contentType: string) => {
    const boundary = /boundary=(.+)$/.exec(contentType)![1];
    const parts = body.split(`--${boundary}`).slice(1, 3);
    const [meta, media] = parts.map((p) => p.slice(p.indexOf('\r\n\r\n') + 4, p.lastIndexOf('\r\n')));
    return { meta: JSON.parse(meta) as Partial<FakeFile>, content: media };
  };

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  const handler = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? 'GET';
    requests.push(`${method} ${url.pathname}`);
    const headers = init.headers as Record<string, string>;
    if (headers.Authorization !== 'Bearer good-token') return json({ error: { message: 'bad token' } }, 401);
    const isBlob = init.body instanceof Blob;
    const body = isBlob ? String.fromCharCode(...new Uint8Array(await (init.body as Blob).arrayBuffer())) : String(init.body ?? '');
    const path = url.pathname.replace(/^\/(upload\/)?drive\/v3/, '');

    if (path === '/about') return json({ user: { displayName: 'Test User' } });
    if (path === '/files' && method === 'GET') {
      const q = url.searchParams.get('q')!;
      const list = [...files.values()].filter((f) => matches(f, q)).sort((a, b) => a.createdTime - b.createdTime);
      return json({ files: list.map(view) });
    }
    if (path === '/files' && method === 'POST') {
      const multipart = url.searchParams.get('uploadType') === 'multipart';
      const { meta, content } = multipart
        ? parseMultipart(body, headers['Content-Type'])
        : { meta: JSON.parse(body) as Partial<FakeFile>, content: '' };
      const f: FakeFile = {
        id: `f${++seq}`,
        name: meta.name!,
        mimeType: meta.mimeType ?? 'application/octet-stream',
        parents: meta.parents ?? ['root'],
        trashed: false,
        content,
        binary: isBlob,
        appProperties: meta.appProperties ?? {},
        modifiedTime: new Date().toISOString(),
        createdTime: seq,
      };
      files.set(f.id, f);
      return json(view(f));
    }
    const m = /^\/files\/([^/]+)(\/export)?$/.exec(path);
    const f = m && files.get(m[1]);
    if (!f) return json({ error: { message: 'File not found' } }, 404);
    if (m![2]) return new Response(`# Exported doc\n- from google docs\n`);
    if (method === 'GET' && url.searchParams.get('alt') === 'media')
      return new Response(f.binary ? Uint8Array.from(f.content, (c) => c.charCodeAt(0)) : f.content);
    if (method === 'PATCH') {
      const { meta, content } =
        url.searchParams.get('uploadType') === 'multipart'
          ? parseMultipart(body, headers['Content-Type'])
          : { meta: JSON.parse(body) as Partial<FakeFile>, content: undefined };
      if (meta.name) f.name = meta.name;
      if (meta.trashed) f.trashed = true;
      if (meta.appProperties) f.appProperties = { ...f.appProperties, ...meta.appProperties };
      if (content !== undefined) f.content = content;
      return json(view(f));
    }
    return json({ error: { message: `unhandled ${method} ${path}` } }, 400);
  };

  return { files, requests, handler };
}

describe('DriveBackend (against a fake Drive API)', () => {
  let drive: ReturnType<typeof fakeDrive>;
  beforeEach(() => {
    drive = fakeDrive();
    vi.stubGlobal('fetch', vi.fn(drive.handler));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('creates the folder structure once and reuses it', async () => {
    const store = new ChecklistStore(new DriveBackend(() => 'good-token', "Gavin's Checklists"));
    await store.init();
    await new ChecklistStore(new DriveBackend(() => 'good-token', "Gavin's Checklists")).init();
    const names = [...drive.files.values()].map((f) => f.name).sort();
    expect(names).toEqual([
      'Checklists',
      "Gavin's Checklists",
      'Photos',
      'README.md',
      'Sessions',
      'Setups',
      'kiss-sidewinder-pre-dive.json',
      'settings.json',
    ]);
  });

  it('stores sessions as readable files that are renamed with their status', async () => {
    const store = new ChecklistStore(new DriveBackend(() => 'good-token', 'CCR Checklists'));
    await store.init();
    const [file] = await store.listChecklists();
    expect(file.checklist?.name).toBe('Kiss Sidewinder Protec');

    let session = await store.saveSession(
      newSession({ checklist: file.checklist!, mode: 'guided', diver: 'Test User', cellDeviationThreshold: 5 }),
    );
    const sessionsFolder = [...drive.files.values()].find((f) => f.name === 'Sessions')!;
    const stored = drive.files.get(session.id)!;
    expect(stored.parents).toEqual([sessionsFolder.id]);
    expect(stored.mimeType).toBe('text/markdown');
    expect(stored.name).toMatch(/ - Kiss Sidewinder Protec - ONGOING\.md$/);
    expect(stored.appProperties).toMatchObject({ ccrType: 'session', status: 'ongoing', diver: 'Test User' });

    session = { ...session, status: 'abandoned' };
    await store.saveSession(session);
    expect(drive.files.get(session.id)!.name).toMatch(/ABANDONED\.md$/);
    expect(drive.files.get(session.id)!.content).toContain('⛔ ABANDONED');
    expect((await store.listSessions()).map((s) => s.status)).toEqual(['abandoned']);
    expect((await store.loadSession(session.id)).status).toBe('abandoned');
  });

  it('saves settings.json in the root folder', async () => {
    const store = new ChecklistStore(new DriveBackend(() => 'good-token', 'CCR Checklists'));
    await store.init();
    const { settings } = await store.loadSettings();
    await store.saveSettings({ ...settings, theme: 'light' });
    const file = [...drive.files.values()].find((f) => f.name === 'settings.json')!;
    expect(JSON.parse(file.content).theme).toBe('light');
  });

  it('turns 401 responses into AuthExpiredError', async () => {
    const store = new ChecklistStore(new DriveBackend(() => 'expired', 'CCR Checklists'));
    await expect(store.init()).rejects.toBeInstanceOf(AuthExpiredError);
  });

  it('uploads photos as binary files to the Photos folder', async () => {
    const store = new ChecklistStore(new DriveBackend(() => 'good-token', 'CCR Checklists'));
    await store.init();
    const session = await store.saveSession(
      newSession({ checklist: DEFAULT_CHECKLISTS[0], mode: 'guided', diver: 'Test User', cellDeviationThreshold: 5 }),
    );
    const bytes = new Uint8Array([0xff, 0xd8, 0x00, 0x0d, 0x0a, 0x2d, 0x2d, 0x80, 0xfe, 0xff, 0xd9]);
    const item = DEFAULT_CHECKLISTS[0].items[0];
    const ref = await store.savePhoto(session, item, new Blob([bytes], { type: 'image/jpeg' }), 'screen', { phase: 'air' });

    const stored = drive.files.get(ref.fileId)!;
    const photosFolder = [...drive.files.values()].find((f) => f.name === 'Photos')!;
    expect(stored.parents).toEqual([photosFolder.id]);
    expect(stored.mimeType).toBe('image/jpeg');
    expect(ref).toMatchObject({ role: 'screen', phase: 'air', webViewLink: `https://drive.google.com/file/d/${ref.fileId}/view` });
    const back = new Uint8Array(await (await store.photoBlob(ref.fileId)).arrayBuffer());
    expect([...back]).toEqual([...bytes]);
  });
});
