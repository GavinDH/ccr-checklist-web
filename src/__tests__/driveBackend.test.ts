import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newRun } from '../lib/runFormat';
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
    const body = String(init.body ?? '');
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
    if (method === 'GET' && url.searchParams.get('alt') === 'media') return new Response(f.content);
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
      'Example - Daily check.md',
      "Gavin's Checklists",
      'README.md',
      'Runs',
      'Templates',
      'settings.json',
    ]);
  });

  it('stores runs as readable files that are renamed with their status', async () => {
    const backend = new DriveBackend(() => 'good-token', 'CCR Checklists');
    const store = new ChecklistStore(backend);
    await store.init();
    const { settings } = await store.loadSettings();
    const [tpl] = await store.listTemplates();
    expect(tpl.template?.title).toBe('Daily check');

    let run = newRun({ template: tpl.template!, templateId: tpl.id, templateName: tpl.fileName, operator: 'Test User' });
    run = await store.saveRun(run, settings);
    const runsFolder = [...drive.files.values()].find((f) => f.name === 'Runs')!;
    const file = drive.files.get(run.id)!;
    expect(file.parents).toEqual([runsFolder.id]);
    expect(file.mimeType).toBe('text/markdown');
    expect(file.name).toMatch(/ - Daily check - IN PROGRESS\.md$/);
    expect(file.appProperties).toMatchObject({ ccrType: 'run', status: 'in_progress', operator: 'Test User' });

    await store.saveRun({ ...run, status: 'completed', finishedAt: new Date().toISOString() }, settings);
    expect(drive.files.get(run.id)!.name).toMatch(/COMPLETED\.md$/);
    expect(drive.files.get(run.id)!.content).toContain('✅ COMPLETED');

    const runs = await store.listRuns();
    expect(runs.map((r) => r.status)).toEqual(['completed']);
    expect((await store.loadRun(run.id)).status).toBe('completed');
  });

  it('reads Google Docs templates through the markdown export', async () => {
    const backend = new DriveBackend(() => 'good-token', 'CCR Checklists');
    const store = new ChecklistStore(backend);
    await store.init();
    const templatesFolder = [...drive.files.values()].find((f) => f.name === 'Templates')!;
    drive.files.set('doc1', {
      id: 'doc1',
      name: 'My doc',
      mimeType: 'application/vnd.google-apps.document',
      parents: [templatesFolder.id],
      trashed: false,
      content: '',
      appProperties: {},
      modifiedTime: new Date().toISOString(),
      createdTime: 999,
    });
    const doc = (await store.listTemplates()).find((t) => t.id === 'doc1')!;
    expect(doc.format).toBe('gdoc');
    expect(doc.template?.sections[0].items[0].text).toBe('from google docs');
  });

  it('turns 401 responses into AuthExpiredError', async () => {
    const store = new ChecklistStore(new DriveBackend(() => 'expired', 'CCR Checklists'));
    await expect(store.init()).rejects.toBeInstanceOf(AuthExpiredError);
  });
});
