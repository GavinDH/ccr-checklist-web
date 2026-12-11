import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext, useApp, type AppContextValue } from './AppContext';
import { forgetToken, signIn, signOut, storedToken } from './auth/googleAuth';
import { getClientId, getLastMode, getRootFolderName, setLastMode, type Mode } from './config';
import type { AppSettings } from './lib/types';
import { href, useRoute } from './router';
import { ChecklistStore } from './storage/ChecklistStore';
import { DemoBackend } from './storage/DemoBackend';
import { AuthExpiredError, DriveBackend } from './storage/DriveBackend';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { LandingPage } from './pages/LandingPage';
import { RunPage } from './pages/RunPage';
import { SettingsPage } from './pages/SettingsPage';
import { TemplateEditPage } from './pages/TemplateEditPage';
import { TemplatesPage } from './pages/TemplatesPage';

interface Session {
  store: ChecklistStore;
  settings: AppSettings;
  settingsError?: string;
  userName: string;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const tokenRef = useRef<string>('');

  const connect = useCallback(async (mode: Mode, opts: { interactive: boolean }) => {
    setError(null);
    setBusy(mode === 'drive' ? 'Connecting to Google Drive…' : 'Opening demo…');
    try {
      let backend;
      if (mode === 'drive') {
        const existing = storedToken();
        if (existing) tokenRef.current = existing;
        else if (opts.interactive) tokenRef.current = await signIn(getClientId());
        else throw new Error('Please sign in.');
        backend = new DriveBackend(() => tokenRef.current, getRootFolderName());
      } else {
        backend = new DemoBackend();
      }
      const store = new ChecklistStore(backend);
      setBusy(mode === 'drive' ? 'Preparing your Drive folder…' : 'Preparing demo…');
      await store.init();
      const [{ settings, error: settingsError }, userName] = await Promise.all([
        store.loadSettings(),
        backend.userName(),
      ]);
      setLastMode(mode);
      setSession({ store, settings, settingsError, userName });
    } catch (e) {
      if (e instanceof AuthExpiredError) forgetToken();
      if (opts.interactive) setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }, []);

  // Reconnect automatically after a page reload when possible.
  useEffect(() => {
    const mode = getLastMode();
    if (mode === 'demo' || (mode === 'drive' && storedToken())) {
      void connect(mode, { interactive: false });
    }
  }, [connect]);

  const reconnect = useCallback(async () => {
    try {
      tokenRef.current = await signIn(getClientId(), { silent: true });
      setExpired(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const disconnect = useCallback(() => {
    if (session?.store.backend.kind === 'drive') signOut();
    setLastMode(null);
    setSession(null);
    setExpired(false);
    window.location.hash = '#/';
  }, [session]);

  const reportError = useCallback((e: unknown) => {
    if (e instanceof AuthExpiredError) {
      forgetToken();
      setExpired(true);
      return;
    }
    console.error(e);
    setError(e instanceof Error ? e.message : String(e));
  }, []);

  const ctx: AppContextValue | null = useMemo(
    () =>
      session && {
        ...session,
        setSettings: (settings: AppSettings) => setSession((s) => s && { ...s, settings, settingsError: undefined }),
        reportError,
        disconnect,
      },
    [session, reportError, disconnect],
  );

  useEffect(() => {
    document.title = session?.settings.appTitle ?? 'CCR Checklists';
  }, [session?.settings.appTitle]);

  if (!ctx) {
    return <LandingPage busy={busy} error={error} onConnect={(mode) => void connect(mode, { interactive: true })} />;
  }

  return (
    <AppContext.Provider value={ctx}>
      <Shell />
      {expired && (
        <div className="modal-backdrop">
          <div className="modal" role="dialog" aria-modal="true">
            <h2>Session expired</h2>
            <p>Your Google sign-in has expired (they last about an hour). Reconnect to keep saving to Drive.</p>
            <p className="muted">Unsaved changes are kept on this page and will be saved after reconnecting.</p>
            <div className="row">
              <button className="btn primary" onClick={() => void reconnect()}>
                Reconnect to Google
              </button>
            </div>
          </div>
        </div>
      )}
      {error && (
        <div className="toast error" role="alert">
          <span>{error}</span>
          <button className="btn small" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}

function Shell() {
  const route = useRoute();
  const { settings, settingsError, store, userName, disconnect } = useApp();
  const driveUrl = store.backend.folderUrl('root');

  const nav: Array<[string, string, boolean]> = [
    ['Checklists', href({ name: 'home' }), route.name === 'home' || route.name === 'run'],
    ['History', href({ name: 'history' }), route.name === 'history'],
    ['Templates', href({ name: 'templates' }), route.name === 'templates' || route.name === 'template-edit'],
    ['Settings', href({ name: 'settings' }), route.name === 'settings'],
  ];

  let page;
  switch (route.name) {
    case 'home':
      page = <HomePage />;
      break;
    case 'history':
      page = <HistoryPage />;
      break;
    case 'run':
      page = <RunPage key={route.id} id={route.id} />;
      break;
    case 'templates':
      page = <TemplatesPage />;
      break;
    case 'template-edit':
      page = <TemplateEditPage key={route.id ?? 'new'} id={route.id} />;
      break;
    case 'settings':
      page = <SettingsPage />;
      break;
  }

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/">
          <span aria-hidden>☑️</span> {settings.appTitle}
        </a>
        <nav>
          {nav.map(([label, link, active]) => (
            <a key={label} href={link} className={active ? 'active' : ''}>
              {label}
            </a>
          ))}
        </nav>
        <div className="account">
          {store.backend.kind === 'demo' ? (
            <span className="badge warn" title="Data is only stored in this browser">
              Demo mode
            </span>
          ) : (
            driveUrl && (
              <a className="badge" href={driveUrl} target="_blank" rel="noreferrer" title="Open the folder in Google Drive">
                📁 Drive folder
              </a>
            )
          )}
          <span className="muted user">{userName}</span>
          <button className="btn small ghost" onClick={disconnect}>
            Sign out
          </button>
        </div>
      </header>
      {settingsError && <div className="banner error">{settingsError} Default settings are used.</div>}
      <main className="content">{page}</main>
    </div>
  );
}
