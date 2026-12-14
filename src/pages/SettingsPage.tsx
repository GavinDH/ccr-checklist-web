import { useState } from 'react';
import { useApp } from '../AppContext';
import {
  Cloud,
  ExternalLink,
  FolderOpen,
  Gauge,
  Info,
  LogOut,
  Moon,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
  User,
  Waves,
} from 'lucide-react';
import { Group, Modal, PageHeader, Row, Segmented } from '../components/ui';
import { canShowInstallGuide, showInstallGuide } from '../components/install';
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
    <>
      <PageHeader
        title="Settings"
        subtitle={
          <>
            Stored in <code>settings.json</code> in your Drive folder.
          </>
        }
        actions={
          <button className="icon-btn surface" onClick={() => void reloadFromDrive()} aria-label="Reload from Drive" title="Reload from Drive">
            <RefreshCw size={18} />
          </button>
        }
      />
      {reloadMessage && (
        <div className="callout" style={{ marginBottom: 16 }}>
          {reloadMessage}
        </div>
      )}

      <Group title="Storage">
        <Row
          icon={<Cloud size={20} />}
          label={isDrive ? 'Google Drive' : 'Demo mode'}
          description={isDrive ? `Signed in as ${userName}` : 'Everything is stored in this browser only.'}
        />
        {isDrive && rootUrl && (
          <Row
            icon={<FolderOpen size={20} />}
            iconTone="neutral"
            label={getRootFolderName()}
            description="Open the folder in Google Drive"
            href={rootUrl}
            external
            trailing={<ExternalLink size={16} />}
          />
        )}
        <Row icon={<LogOut size={20} />} iconTone="danger" label="Sign out" danger onClick={disconnect} />
      </Group>

      {canShowInstallGuide() && (
        <Group>
          <Row
            icon={<Smartphone size={20} />}
            label="Add to home screen"
            description="Open the app full screen from your home screen."
            onClick={showInstallGuide}
            chevron
          />
        </Group>
      )}

      <Group title="Diver" footer="Recorded on every session. Leave empty to use your Google account name.">
        <div className="row-block">
          <label className="field">
            <span className="inline-icon">
              <User size={16} /> Name
            </span>
            <input
              value={diverInput}
              placeholder={userName || 'Your name'}
              onChange={(e) => setDiverInput(e.target.value)}
              onBlur={() => diverInput !== settings.diverName && void updateSettings({ diverName: diverInput.trim() })}
            />
          </label>
        </div>
      </Group>

      <Group title="Appearance" footer="Dark mode is easier on the eyes in dim preparation areas.">
        <div className="row-block">
          <Segmented
            label="Theme"
            value={settings.theme}
            onChange={(theme) => void updateSettings({ theme })}
            options={[
              { value: 'light', label: <span className="inline-icon"><Sun size={16} /> Light</span> },
              { value: 'dark', label: <span className="inline-icon"><Moon size={16} /> Dark</span> },
            ]}
          />
        </div>
      </Group>

      <Group title="Calibration" footer="Default is 5%. Warnings outside this range never block checklist progression.">
        <Row
          icon={<Gauge size={20} />}
          label="Deviation threshold"
          description="Cell linearity, ± %"
          trailing={
            <input
              className="inline-input"
              aria-label="Cell deviation threshold (%)"
              inputMode="decimal"
              value={thresholdInput}
              placeholder="5"
              onChange={(e) => setThresholdInput(e.target.value)}
              onBlur={handleThresholdBlur}
            />
          }
        />
      </Group>

      <Group title="Safety & data">
        <Row
          icon={<ShieldAlert size={20} />}
          iconTone="warning"
          label="Safety disclaimer"
          onClick={() => setShowDisclaimer(true)}
          chevron
        />
        <Row
          icon={<Trash2 size={20} />}
          iconTone="danger"
          label="Remove all previous checklists"
          description={historyMessage ?? 'Moves session files to the Drive trash.'}
          danger
          onClick={() => setShowDeleteHistory(true)}
        />
      </Group>

      <Group title="About">
        <Row
          icon={<Info size={20} />}
          iconTone="neutral"
          label="CCR Checklist"
          description={`Version ${APP_VERSION} (web). Your checklists, settings and history are readable files in your own Google Drive.`}
        />
        <Row
          icon={<Waves size={20} />}
          label="Shoutout to Nova Diving"
          description="nova-diving.com"
          href="http://nova-diving.com"
          external
          trailing={<ExternalLink size={16} />}
        />
      </Group>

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
          <p>The user is always responsible for their own rebreather setup and safety checks.</p>
          <p>This application is a support tool only and does not guarantee correctness or safety.</p>
          <p>Always follow manufacturer procedures and certified training practices.</p>
        </Modal>
      )}

      {showDeleteHistory && (
        <Modal
          title="Delete all previous checklists?"
          onClose={() => setShowDeleteHistory(false)}
          footer={
            <>
              <button className="btn" disabled={deleting} onClick={() => setShowDeleteHistory(false)}>
                Cancel
              </button>
              <button className="btn danger-solid" disabled={deleting} onClick={() => void handleDeleteHistory()}>
                {deleting ? 'Deleting...' : 'Delete all'}
              </button>
            </>
          }
        >
          <p>
            This will remove all saved checklist history, including any in-progress checklists shown in history. The
            files are moved to the Google Drive trash.
          </p>
        </Modal>
      )}
    </>
  );
}
