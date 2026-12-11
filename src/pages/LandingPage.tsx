import { useState } from 'react';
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
      <div className="card landing-card">
        <h1>
          <span className="brand-icon" aria-hidden>
            ✓
          </span>{' '}
          CCR Checklist
        </h1>
        <p className="lead">
          Safety-focused, timestamped pre-dive checklists for closed-circuit rebreathers. Your{' '}
          <strong>Google Drive</strong> is the only backend: checklists, settings and every session you run are stored
          as readable files in one Drive folder.
        </p>

        <button className="btn primary big" disabled={!!busy || !canConnect} onClick={connectDrive}>
          <GoogleLogo /> Sign in with Google
        </button>
        {!canConnect && <p className="muted small">Enter a Google OAuth Client ID below first.</p>}

        <button className="link-btn" onClick={() => setShowAdvanced((v) => !v)}>
          {showAdvanced ? '▾' : '▸'} Connection settings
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
                <small className="muted">
                  Create one in Google Cloud Console (APIs &amp; Services → Credentials → OAuth client ID → Web
                  application) and add <code>{window.location.origin}</code> as an authorised JavaScript origin. See
                  the README for step-by-step instructions.
                </small>
              </label>
            )}
            <label className="field">
              <span>Drive folder name</span>
              <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={DEFAULT_ROOT_FOLDER} />
              <small className="muted">
                Created in the root of your My Drive if it doesn't exist yet. Use a different name to keep separate
                sets of checklists.
              </small>
            </label>
          </div>
        )}

        {busy && <p className="status">⏳ {busy}</p>}
        {error && (
          <p className="status error" role="alert">
            {error}
          </p>
        )}

        <hr />
        <p className="muted small">
          This app is a support tool only. The user is always responsible for their own rebreather setup and safety
          checks; always follow manufacturer procedures and certified training practices.
        </p>
        <p className="muted small">
          Just looking? <button className="link-btn inline" disabled={!!busy} onClick={() => onConnect('demo')}>
            Try the demo
          </button>{' '}
          — data stays in this browser only.
        </p>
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
