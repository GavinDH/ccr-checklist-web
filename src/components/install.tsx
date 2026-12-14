import { useEffect, useState, type ReactNode } from 'react';
import { Download, EllipsisVertical, Ellipsis, Share, SquarePlus, ToggleRight, X } from 'lucide-react';
import { AppMark } from './ui';

// Shows once, the first time someone opens the site on a phone, how to put
// the app on the home screen. iPhone has no install button for websites, so
// it walks through Safari's menu; Android Chrome can install with one tap.

const SEEN_KEY = 'ccr-install-hint-seen';
const SHOW_EVENT = 'ccr-show-install';

type Platform = 'ios' | 'android' | 'other';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// Chrome fires this early, often before React has mounted: keep it.
let deferredPrompt: InstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // We show our own sheet instead of Chrome's mini bar.
    deferredPrompt = e as InstallPromptEvent;
    promptListeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    localStorage.setItem(SEEN_KEY, 'installed');
    promptListeners.forEach((f) => f());
  });
}

export function platform(): Platform {
  const ua = navigator.userAgent;
  // iPads report themselves as a Mac, but have touch.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'other';
}

/** Running from the home screen (not in a browser tab). */
export function isInstalled(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Whether showing the guide makes sense here (a phone, in the browser). */
export function canShowInstallGuide(): boolean {
  return platform() !== 'other' && !isInstalled();
}

/** Opens the guide again (e.g. from Settings). */
export function showInstallGuide() {
  window.dispatchEvent(new Event(SHOW_EVENT));
}

function Step(props: { n: number; icon: ReactNode; children: ReactNode }) {
  return (
    <li className="install-step">
      <span className="install-step-n">{props.n}</span>
      <span className="install-step-icon" aria-hidden>
        {props.icon}
      </span>
      <span>{props.children}</span>
    </li>
  );
}

export function InstallGuide() {
  const [open, setOpen] = useState(() => {
    try {
      return canShowInstallGuide() && !localStorage.getItem(SEEN_KEY);
    } catch {
      return false;
    }
  });
  const [, rerender] = useState(0);
  const [step, setStep] = useState(0);
  const os = platform();

  useEffect(() => {
    const update = () => rerender((n) => n + 1);
    const show = () => {
      setStep(0);
      setOpen(true);
    };
    promptListeners.add(update);
    window.addEventListener(SHOW_EVENT, show);
    return () => {
      promptListeners.delete(update);
      window.removeEventListener(SHOW_EVENT, show);
    };
  }, []);

  if (!open) return null;

  const close = () => {
    localStorage.setItem(SEEN_KEY, 'dismissed');
    setOpen(false);
  };

  const install = async () => {
    const e = deferredPrompt;
    if (!e) return;
    await e.prompt();
    const { outcome } = await e.userChoice;
    deferredPrompt = null;
    if (outcome === 'accepted') {
      localStorage.setItem(SEEN_KEY, 'installed');
      setOpen(false);
    }
  };

  const ua = navigator.userAgent;
  const iosOtherBrowser = os === 'ios' && /CriOS|FxiOS|EdgiOS/.test(ua);

  // iPhone: one step at a time, pointing at the toolbar where the button is.
  const iosSteps = [
    {
      icon: <Share size={26} />,
      title: 'Tap the Share button',
      body: iosOtherBrowser ? (
        <>
          It is in the address bar at the top (Chrome) or in the menu. If you don't see <em>Add to Home Screen</em> later, open this page in
          Safari.
        </>
      ) : (
        <>
          In the toolbar at the bottom of Safari. On newer iPhones, tap <Ellipsis size={15} className="inline-icon" /> first, then{' '}
          <strong>Share</strong>.
        </>
      ),
    },
    {
      icon: <SquarePlus size={26} />,
      title: 'Choose “Add to Home Screen”',
      body: (
        <>
          Scroll down the list of actions. On some iPhones it is under <strong>View More</strong>.
        </>
      ),
    },
    {
      icon: <ToggleRight size={26} />,
      title: 'Tap “Add”',
      body: (
        <>
          Keep <strong>Open as Web App</strong> switched on if you see it. The app then opens from your home screen, full screen, like any
          other app.
        </>
      ),
    },
  ];

  return (
    <div className="install-backdrop" onClick={close}>
      <div className={`install-sheet ${os}`} role="dialog" aria-modal="true" aria-label="Add to your home screen" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="icon-btn install-close" aria-label="Not now" onClick={close}>
          <X size={18} />
        </button>
        <div className="install-head">
          <AppMark size={52} />
          <div>
            <h2>Put CCR Checklist on your home screen</h2>
            <p className="muted small">It opens full screen like an app, one tap away at the dive site.</p>
          </div>
        </div>

        {os === 'ios' ? (
          <>
            <div className="install-card">
              <span className="install-card-icon">{iosSteps[step].icon}</span>
              <span className="step-label">
                Step {step + 1} of {iosSteps.length}
              </span>
              <h3>{iosSteps[step].title}</h3>
              <p className="muted">{iosSteps[step].body}</p>
            </div>
            <div className="install-dots" aria-hidden>
              {iosSteps.map((_, i) => (
                <span key={i} className={i === step ? 'on' : ''} />
              ))}
            </div>
            <div className="install-actions">
              {step > 0 ? (
                <button type="button" className="btn surface" onClick={() => setStep(step - 1)}>
                  Back
                </button>
              ) : (
                <button type="button" className="btn ghost" onClick={close}>
                  Not now
                </button>
              )}
              {step < iosSteps.length - 1 ? (
                <button type="button" className="btn primary" onClick={() => setStep(step + 1)}>
                  Next
                </button>
              ) : (
                <button type="button" className="btn primary" onClick={close}>
                  Done
                </button>
              )}
            </div>
          </>
        ) : deferredPrompt ? (
          <>
            <p>Install it with one tap. You can remove it again like any other app.</p>
            <div className="install-actions">
              <button type="button" className="btn ghost" onClick={close}>
                Not now
              </button>
              <button type="button" className="btn primary" onClick={() => void install()}>
                <Download size={18} /> Install app
              </button>
            </div>
          </>
        ) : (
          <>
            <ol className="install-steps">
              <Step n={1} icon={<EllipsisVertical size={20} />}>
                Tap the <strong>menu</strong> (⋮) at the top right of the browser.
              </Step>
              <Step n={2} icon={<SquarePlus size={20} />}>
                Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.
              </Step>
              <Step n={3} icon={<Download size={20} />}>
                Confirm with <strong>Install</strong> (or <strong>Add</strong>).
              </Step>
            </ol>
            <div className="install-actions">
              <button type="button" className="btn ghost" onClick={close}>
                Not now
              </button>
              <button type="button" className="btn primary" onClick={close}>
                Got it
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
