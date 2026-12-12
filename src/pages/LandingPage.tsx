import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Clock, FileText, FolderLock, ShieldCheck } from 'lucide-react';
import { AppMark } from '../components/ui';
import {
  BUILD_CLIENT_ID,
  DEFAULT_ROOT_FOLDER,
  getClientId,
  getRootFolderName,
  setClientId,
  setRootFolderName,
  type Mode,
} from '../config';

interface Props {
  busy: string | null;
  error: string | null;
  onConnect(mode: Mode): void;
}

export function LandingPage({ busy, error, onConnect }: Props) {
  const [clientId, setClientIdState] = useState(getClientId());
  const [folder, setFolder] = useState(getRootFolderName());
  const [showAdvanced, setShowAdvanced] = useState(!getClientId());

  const connectDrive = () => {
    if (!BUILD_CLIENT_ID) setClientId(clientId);
    setRootFolderName(folder);
    onConnect('drive');
  };

  const canConnect = Boolean(BUILD_CLIENT_ID || clientId.trim());

  return (
    <div className="landing">
      <div className="landing-inner">
        <div className="landing-hero">
          <AppMark size={64} />
          <h1>CCR Checklist</h1>
          <p className="lead">Safety-focused, timestamped pre-dive checklists for closed-circuit rebreathers.</p>
        </div>

        <div className="card features">
          <Feature icon={<Clock size={20} />} title="Every step timestamped" text="Guided or free order, with cell mV and linearity checks." />
          <Feature icon={<FolderLock size={20} />} title="Your Drive is the backend" text="Checklists, settings and history live in one folder you own." />
          <Feature icon={<FileText size={20} />} title="Readable without the app" text="Each session is a plain Markdown file you can open anywhere." />
        </div>

        <div className="landing-card">
          <button className="btn lg block google-btn" disabled={!!busy || !canConnect} onClick={connectDrive}>
            <GoogleLogo /> Continue with Google
          </button>
          {!canConnect && <p className="muted small center">Enter a Google OAuth Client ID under Connection settings first.</p>}
          {busy && (
            <p className="inline-icon muted small" style={{ justifyContent: 'center' }}>
              <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} /> {busy}
            </p>
          )}
          {error && (
            <div className="callout danger" role="alert">
              {error}
            </div>
          )}

          <div className="divider">or</div>
          <button className="btn tinted lg block" disabled={!!busy} onClick={() => onConnect('demo')}>
            Try the demo
          </button>
          <p className="muted tiny" style={{ textAlign: 'center' }}>
            Demo data stays in this browser only.
          </p>
        </div>

        <div className="card stack-sm" style={{ padding: 16 }}>
          <button className="link-btn" style={{ color: 'var(--text)' }} onClick={() => setShowAdvanced((v) => !v)}>
            {showAdvanced ? <ChevronDown size={18} /> : <ChevronRight size={18} />} Connection settings
          </button>
          {showAdvanced && (
            <div className="advanced">
              {!BUILD_CLIENT_ID && (
                <label className="field">
                  <span>Google OAuth Client ID</span>
                  <input
                    value={clientId}
                    onChange={(e) => setClientIdState(e.target.value)}
                    placeholder="1234567890-abc.apps.googleusercontent.com"
                    spellCheck={false}
                  />
                  <small>
                    Create one in Google Cloud Console (APIs &amp; Services → Credentials → OAuth client ID → Web
                    application) and add <code>{window.location.origin}</code> as an authorised JavaScript origin. See
                    the README for step-by-step instructions.
                  </small>
                </label>
              )}
              <label className="field">
                <span>Drive folder name</span>
                <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={DEFAULT_ROOT_FOLDER} />
                <small>
                  Created in the root of your My Drive if it doesn&apos;t exist yet. Use a different name to keep
                  separate sets of checklists.
                </small>
              </label>
            </div>
          )}
        </div>

        <p className="muted tiny inline-icon" style={{ alignItems: 'flex-start', padding: '0 4px' }}>
          <ShieldCheck size={16} />
          <span>
            A support tool only. You are always responsible for your own rebreather setup and safety checks; follow
            manufacturer procedures and certified training practices.
          </span>
        </p>
      </div>
    </div>
  );
}

function Feature(props: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="feature">
      <span className="row-icon tone-accent">{props.icon}</span>
      <div>
        <strong>{props.title}</strong>
        <span className="muted small">{props.text}</span>
      </div>
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
