import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardCheck, FolderOpen, Home, ListChecks, Settings, Weight, X } from 'lucide-react';
import { AppMark, Modal } from './components/ui';
import { AppContext, useApp, type AppContextValue } from './AppContext';
import { forgetToken, signIn, signOut, storedToken } from './auth/googleAuth';
import { getClientId, getLastMode, getRootFolderName, setLastMode, type Mode } from './config';
import type { AppSettings, ThemePreference } from './lib/types';
import { ChecklistEditPage } from './pages/ChecklistEditPage';
import { ChecklistsPage } from './pages/ChecklistsPage';
import { HomePage } from './pages/HomePage';
import { LandingPage } from './pages/LandingPage';
import { SessionPage } from './pages/SessionPage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupEditPage } from './pages/SetupEditPage';
import { SetupPage } from './pages/SetupPage';
import { SetupsPage } from './pages/SetupsPage';
import { StartPage } from './pages/StartPage';
import { href, useRoute } from './router';
import { ChecklistStore } from './storage/ChecklistStore';
import { DemoBackend } from './storage/DemoBackend';
import { AuthExpiredError, DriveBackend } from './storage/DriveBackend';

interface Session {
  store: ChecklistStore;
  settings: AppSettings;
  settingsError?: string;
  userName: string;
}

const THEME_KEY = 'ccr-theme';

/** Theme is applied before sign-in too (remembered locally, synced from settings.json). */
function applyTheme(theme: ThemePreference) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const tokenRef = useRef<string>('');

  useEffect(() => {
    const stored = localStorage.getItem(THEME_KEY);
    const system = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(stored === 'light' || stored === 'dark' ? stored : system);
  }, []);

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
      const [{ settings, error: settingsError }, userName] = await Promise.all([store.loadSettings(), backend.userName()]);
      setLastMode(mode);
      applyTheme(settings.theme);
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

  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = session?.settings ?? null;

  const ctx: AppContextValue | null = useMemo(() => {
    if (!session) return null;
    return {
      ...session,
      setSettings: (settings: AppSettings) => {
        applyTheme(settings.theme);
        setSession((s) => s && { ...s, settings, settingsError: undefined });
      },
      updateSettings: async (patch: Partial<AppSettings>) => {
        const next = { ...settingsRef.current!, ...patch };
        settingsRef.current = next;
        applyTheme(next.theme);
        setSession((s) => s && { ...s, settings: next, settingsError: undefined });
        try {
          await session.store.saveSettings(next);
        } catch (e) {
          reportError(e);
        }
      },
      reportError,
      disconnect,
    };
  }, [session, reportError, disconnect]);

  if (!ctx) {
    return <LandingPage busy={busy} error={error} onConnect={(mode) => void connect(mode, { interactive: true })} />;
  }

  return (
    <AppContext.Provider value={ctx}>
      <Shell />
      {expired && (
        <Modal
          title="Session expired"
          onClose={() => undefined}
          footer={
            <button className="btn primary" onClick={() => void reconnect()}>
              Reconnect to Google
            </button>
          }
        >
          <p>Your Google sign-in has expired (they last about an hour). Reconnect to keep saving to Drive.</p>
          <p className="small">Unsaved changes are kept on this page and will be saved after reconnecting.</p>
        </Modal>
      )}
      {error && (
        <div className="toast" role="alert">
          <span>{error}</span>
          <button className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss">
            <X size={18} />
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}

const TABS = [
  { label: 'Home', icon: Home, route: 'home' as const, match: ['home'] },
  { label: 'Checklists', icon: ListChecks, route: 'checklists' as const, match: ['checklists'] },
  { label: 'Setups', icon: Weight, route: 'setups' as const, match: ['setups'] },
  { label: 'Settings', icon: Settings, route: 'settings' as const, match: ['settings'] },
];

/** Routes that are focused flows: no tab bar, a back link instead (like a pushed screen on iOS). */
const FOCUSED_ROUTES = new Set(['start', 'session', 'checklist-edit', 'setup', 'setup-edit']);
/** Routes that pin a primary action to the bottom of the screen. */
const FOOTER_ROUTES = new Set(['home', 'start', 'checklist-edit', 'setups', 'setup', 'setup-edit']);

function Shell() {
  const route = useRoute();
  const { settingsError, store } = useApp();
  const driveUrl = store.backend.folderUrl('root');
  const showTabs = !FOCUSED_ROUTES.has(route.name);

  let page;
  switch (route.name) {
    case 'home':
      page = <HomePage />;
      break;
    case 'checklists':
      page = <ChecklistsPage message={route.message} />;
      break;
    case 'checklist-edit':
      page = <ChecklistEditPage key={route.fileId ?? 'new'} fileId={route.fileId} />;
      break;
    case 'start':
      page = <StartPage />;
      break;
    case 'session':
      page = <SessionPage key={route.id} id={route.id} />;
      break;
    case 'settings':
      page = <SettingsPage />;
      break;
    case 'setups':
      page = <SetupsPage />;
      break;
    case 'setup':
      page = <SetupPage key={route.id} id={route.id} />;
      break;
    case 'setup-edit':
      page = <SetupEditPage key={`${route.id}-${route.from}`} id={route.id} from={route.from} />;
      break;
  }

  return (
    <div className={`app ${showTabs ? 'has-tabbar' : ''}`}>
      <header className="appbar">
        <div className="appbar-inner">
          <a className="brand" href="#/">
            <AppMark size={28} />
            CCR Checklist
          </a>
          <span className="spacer" />
          {store.backend.kind === 'demo' ? (
            <span className="chip warn" title="Data is only stored in this browser">
              <ClipboardCheck size={14} /> Demo
            </span>
          ) : (
            driveUrl && (
              <a className="chip" href={driveUrl} target="_blank" rel="noreferrer" title="Open the folder in Google Drive">
                <FolderOpen size={14} /> Drive
              </a>
            )
          )}
        </div>
      </header>
      {settingsError && (
        <div className="banner">
          <div className="callout danger">{settingsError} Default settings are used.</div>
        </div>
      )}
      <main className={`content ${FOOTER_ROUTES.has(route.name) ? 'has-footer' : ''}`}>{page}</main>
      {showTabs && (
        <nav className="tabbar" aria-label="Main">
          <div className="tabbar-inner">
            {TABS.map((tab) => {
              const active = tab.match.includes(route.name);
              const Icon = tab.icon;
              return (
                <a
                  key={tab.label}
                  href={href({ name: tab.route } as Parameters<typeof href>[0])}
                  className={`tab ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                >
                  <span className="tab-icon">
                    <Icon size={22} strokeWidth={active ? 2.4 : 2} />
                  </span>
                  {tab.label}
                </a>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
