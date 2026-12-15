import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Home, ListChecks, Settings, Weight, X } from 'lucide-react';
import { AppMark } from './components/ui';
import { AppContext, useApp, type AppContextValue } from './AppContext';
import type { AppSettings, ThemePreference } from './lib/types';
import { ChecklistEditPage } from './pages/ChecklistEditPage';
import { ChecklistsPage } from './pages/ChecklistsPage';
import { HomePage } from './pages/HomePage';
import { SessionPage } from './pages/SessionPage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupEditPage } from './pages/SetupEditPage';
import { SetupPage } from './pages/SetupPage';
import { SetupsPage } from './pages/SetupsPage';
import { StartPage } from './pages/StartPage';
import { href, useRoute } from './router';
import { ChecklistStore } from './storage/ChecklistStore';
import { LocalBackend } from './storage/LocalBackend';

interface Session {
  store: ChecklistStore;
  settings: AppSettings;
  settingsError?: string;
}

const THEME_KEY = 'ccr-theme';

/** Theme is remembered locally so it applies before the data has loaded. */
function applyTheme(theme: ThemePreference) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(THEME_KEY, theme);
}

/**
 * Opens the store once per page load. Two setups running at once (React runs
 * effects twice in development) would each write the starter files.
 */
let opening: Promise<{ store: ChecklistStore; settings: AppSettings; settingsError?: string }> | null = null;
function openStore() {
  opening ??= (async () => {
    const store = new ChecklistStore(new LocalBackend());
    await store.init();
    const { settings, error: settingsError } = await store.loadSettings();
    return { store, settings, settingsError };
  })();
  opening.catch(() => (opening = null));
  return opening;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem(THEME_KEY);
    const system = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(stored === 'light' || stored === 'dark' ? stored : system);
  }, []);

  // Everything is stored on this device: open the store right away.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const opened = await openStore();
        if (cancelled) return;
        applyTheme(opened.settings.theme);
        setSession(opened);
      } catch (e) {
        console.error(e);
        if (!cancelled) setStartError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const reportError = useCallback((e: unknown) => {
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
    };
  }, [session, reportError]);

  if (!ctx) {
    return (
      <div className="splash">
        <AppMark size={56} />
        {startError ? (
          <div className="callout danger" role="alert">
            <p>Could not open the storage on this device: {startError}</p>
            <p className="small">
              Private browsing can block storage. Try a normal window, or reload the page.
            </p>
            <button className="btn primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        ) : (
          <p className="muted">Loading…</p>
        )}
      </div>
    );
  }

  return (
    <AppContext.Provider value={ctx}>
      <Shell />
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
  const { settingsError } = useApp();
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
