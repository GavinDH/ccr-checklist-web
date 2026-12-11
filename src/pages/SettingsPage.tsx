import { useState } from 'react';
import { useApp } from '../AppContext';
import { Modal, Toggle } from '../components/ui';
import { getRootFolderName } from '../config';
import { clampThreshold } from '../lib/settings';

const APP_VERSION = '1.0.0';

/** Mirrors the native Settings tab; settings are stored in settings.json in Drive. */
export function SettingsPage() {
  const { store, settings, setSettings, updateSettings, reportError, userName, disconnect } = useApp();
  const [thresholdInput, setThresholdInput] = useState(String(settings.cellDeviationThreshold));
  const [diverInput, setDiverInput] = useState(settings.diverName);
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [showDeleteHistory, setShowDeleteHistory] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [historyMessage, setHistoryMessage] = useState<string | null>(null);
  const [reloadMessage, setReloadMessage] = useState<string | null>(null);
  const rootUrl = store.backend.folderUrl('root');
  const isDrive = store.backend.kind === 'drive';

  const handleThresholdBlur = () => {
    const parsed = Number(thresholdInput.replace(',', '.'));
    if (thresholdInput.trim() && Number.isFinite(parsed)) {
      const value = clampThreshold(parsed);
      setThresholdInput(String(value));
      if (value !== settings.cellDeviationThreshold) void updateSettings({ cellDeviationThreshold: value });
      return;
    }
    setThresholdInput(String(settings.cellDeviationThreshold));
  };

  const handleDeleteHistory = async () => {
    setDeleting(true);
    setHistoryMessage(null);
    try {
      const n = await store.deleteAllSessions();
      setShowDeleteHistory(false);
      setHistoryMessage(`Saved checklist history was removed (${n} file${n === 1 ? '' : 's'}).`);
    } catch (e) {
      reportError(e);
      setHistoryMessage('Could not remove checklist history. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const reloadFromDrive = async () => {
    try {
      const { settings: fresh, error } = await store.loadSettings();
      setSettings(fresh);
      setThresholdInput(String(fresh.cellDeviationThreshold));
      setDiverInput(fresh.diverName);
      setReloadMessage(error ?? 'Settings reloaded from settings.json.');
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">
            Stored in <code>settings.json</code> in your Drive folder — you can also edit that file directly.
          </p>
        </div>
        <button className="btn small ghost" onClick={() => void reloadFromDrive()}>
          ↻ Reload from Drive
        </button>
      </div>
      {reloadMessage && <div className="callout">{reloadMessage}</div>}

      <section className="card stack-sm">
        <h2>☁️ Google Drive storage</h2>
        {isDrive ? (
          <p>
            Signed in as <strong>{userName}</strong>. Folder: <strong>{getRootFolderName()}</strong>{' '}
            {rootUrl && (
              <a href={rootUrl} target="_blank" rel="noreferrer">
                (open in Drive ↗)
              </a>
            )}
          </p>
        ) : (
          <p>Demo mode: everything is stored in this browser only. Sign out and sign in with Google to use Drive.</p>
        )}
        <div>
          <button className="btn outline" onClick={disconnect}>
            ⎋ Sign out
          </button>
        </div>
      </section>

      <section className="card stack-sm">
        <h2>Diver</h2>
        <label className="field">
          <span>Name recorded on sessions</span>
          <input
            value={diverInput}
            placeholder={userName || 'Your name'}
            onChange={(e) => setDiverInput(e.target.value)}
            onBlur={() => diverInput !== settings.diverName && void updateSettings({ diverName: diverInput.trim() })}
          />
          <small className="muted">Leave empty to use your Google account name.</small>
        </label>
      </section>

      <section className="card stack-sm">
        <h2>Theme Settings</h2>
        <div className="row spread nowrap-row">
          <div>
            <strong>☀️ Light mode</strong>
            <div className="muted small">Use a bright interface for daylight setup.</div>
          </div>
          <Toggle label="Light mode" checked={settings.theme === 'light'} onChange={(on) => on && void updateSettings({ theme: 'light' })} />
        </div>
        <div className="row spread nowrap-row">
          <div>
            <strong>🌙 Dark mode</strong>
            <div className="muted small">Use a low-glare interface for darker preparation areas.</div>
          </div>
          <Toggle label="Dark mode" checked={settings.theme === 'dark'} onChange={(on) => on && void updateSettings({ theme: 'dark' })} />
        </div>
      </section>

      <section className="card stack-sm">
        <h2>Calibration Settings</h2>
        <label className="field">
          <span>Cell deviation threshold (%)</span>
          <small className="muted">Default is 5%. Warnings outside this range do not block checklist progression.</small>
          <input
            inputMode="decimal"
            value={thresholdInput}
            placeholder="5"
            onChange={(e) => setThresholdInput(e.target.value)}
            onBlur={handleThresholdBlur}
          />
        </label>
      </section>

      <section className="card stack-sm">
        <h2>⚠️ Safety Disclaimer</h2>
        <p className="muted">Read the responsibility and use disclaimer for this support tool.</p>
        <div>
          <button className="btn outline" onClick={() => setShowDisclaimer(true)}>
            Open Disclaimer
          </button>
        </div>
      </section>

      <section className="card stack-sm">
        <h2>🗑 Checklist History</h2>
        <p className="muted">Remove saved checklist sessions from your Drive (they are moved to the Drive trash).</p>
        {historyMessage && (
          <p className={historyMessage.startsWith('Could not') ? 'danger-text small' : 'success-text small'}>{historyMessage}</p>
        )}
        <div>
          <button className="btn outline danger" onClick={() => setShowDeleteHistory(true)}>
            Remove all previous checklists
          </button>
        </div>
      </section>

      <section className="card stack-sm">
        <h2>Shoutout to Nova Diving</h2>
        <div>
          <a className="btn outline" href="http://nova-diving.com" target="_blank" rel="noreferrer">
            ↗ nova-diving.com
          </a>
        </div>
      </section>

      <section className="card stack-sm">
        <h2>ℹ️ App Information</h2>
        <p className="muted">Version {APP_VERSION} (web)</p>
        <p className="muted">
          A CCR diving checklist app built to support disciplined, timestamped pre-dive safety procedures. Your
          checklists, settings and history are stored as readable files in your own Google Drive.
        </p>
      </section>

      {showDisclaimer && (
        <Modal
          title="Safety Disclaimer"
          onClose={() => setShowDisclaimer(false)}
          footer={
            <button className="btn primary" onClick={() => setShowDisclaimer(false)}>
              I Understand
            </button>
          }
        >
          <p className="muted">The user is always responsible for their own rebreather setup and safety checks.</p>
          <p className="muted">This application is a support tool only and does not guarantee correctness or safety.</p>
          <p className="muted">Always follow manufacturer procedures and certified training practices.</p>
        </Modal>
      )}

      {showDeleteHistory && (
        <Modal
          title="Delete all previous checklists?"
          onClose={() => setShowDeleteHistory(false)}
          footer={
            <>
              <button className="btn outline" disabled={deleting} onClick={() => setShowDeleteHistory(false)}>
                Cancel
              </button>
              <button className="btn danger-fill" disabled={deleting} onClick={() => void handleDeleteHistory()}>
                {deleting ? 'Deleting...' : 'Delete all'}
              </button>
            </>
          }
        >
          <p className="muted">
            This will remove all saved checklist history, including any in-progress checklists shown in history. The
            files are moved to the Google Drive trash.
          </p>
        </Modal>
      )}
    </div>
  );
}
