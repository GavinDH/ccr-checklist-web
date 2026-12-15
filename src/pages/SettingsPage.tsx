import { useEffect, useRef, useState } from 'react';
import { useApp } from '../AppContext';
import {
  Download,
  ExternalLink,
  Gauge,
  HardDrive,
  Info,
  Moon,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  User,
  Waves,
} from 'lucide-react';
import { Group, Modal, PageHeader, Row, Segmented } from '../components/ui';
import { canShowInstallGuide, isInstalled, showInstallGuide } from '../components/install';
import { backupFileName, makeBackup, parseBackup, type Backup } from '../lib/backup';
import { downloadFile, formatBytes, isIOS } from '../lib/download';
import { clampThreshold } from '../lib/settings';
import { LocalBackend } from '../storage/LocalBackend';

const APP_VERSION = '1.0.0';

/** Mirrors the native Settings tab; settings are stored on this device. */
export function SettingsPage() {
  const { store, settings, updateSettings, reportError } = useApp();
  const [thresholdInput, setThresholdInput] = useState(String(settings.cellDeviationThreshold));
  const [diverInput, setDiverInput] = useState(settings.diverName);
  const [showDisclaimer, setShowDisclaimer] = useState(false);
  const [showDeleteHistory, setShowDeleteHistory] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [historyMessage, setHistoryMessage] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ used: number; persisted: boolean } | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [restore, setRestore] = useState<Backup | null>(null);
  const [restoring, setRestoring] = useState(false);
  const restoreInput = useRef<HTMLInputElement>(null);
  const local = store.backend instanceof LocalBackend ? store.backend : null;

  useEffect(() => {
    void local?.usage().then((u) => u && setUsage(u));
  }, [local]);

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

  const backUp = async () => {
    if (!local) return;
    setBackupMessage(null);
    try {
      const backup = makeBackup(await local.exportAll());
      downloadFile(new Blob([JSON.stringify(backup)], { type: 'application/json' }), backupFileName());
      const n = backup.files.length;
      setBackupMessage(`Backup saved (${n} file${n === 1 ? '' : 's'}).${isIOS() ? ' Find it in the Files app.' : ''}`);
    } catch (e) {
      reportError(e);
    }
  };

  const pickRestore = async (file: File | undefined) => {
    if (!file) return;
    setBackupMessage(null);
    try {
      setRestore(parseBackup(await file.text()));
    } catch (e) {
      setBackupMessage((e as Error).message);
    }
  };

  const doRestore = async () => {
    if (!local || !restore) return;
    setRestoring(true);
    try {
      await local.replaceAll(restore.files);
      window.location.hash = '#/';
      window.location.reload();
    } catch (e) {
      setRestoring(false);
      reportError(e);
    }
  };

  // Safari can clear data of websites that are not used for a while; the
  // home-screen app is kept.
  const storageNote =
    usage && !usage.persisted && !isInstalled()
      ? ' Add the app to your home screen so the browser keeps it, and make a backup now and then.'
      : ' Make a backup now and then.';

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Everything is stored on this device."
      />

      <Group title="Storage" footer={backupMessage ?? undefined}>
        <Row
          icon={<HardDrive size={20} />}
          label="On this device"
          description={`${usage ? `Using ${formatBytes(usage.used)}. ` : ''}Nothing is uploaded.${storageNote}`}
        />
        {local && (
          <>
            <Row
              icon={<Download size={20} />}
              iconTone="neutral"
              label="Back up"
              description="Save all checklists, sessions, setups and photos to one file."
              onClick={() => void backUp()}
              chevron
            />
            <Row
              icon={<Upload size={20} />}
              iconTone="neutral"
              label="Restore from backup"
              description="Replaces the data on this device."
              onClick={() => restoreInput.current?.click()}
              chevron
            />
            <input
              ref={restoreInput}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                void pickRestore(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </>
        )}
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

      <Group title="Diver" footer="Recorded on every session.">
        <div className="row-block">
          <label className="field">
            <span className="inline-icon">
              <User size={16} /> Name
            </span>
            <input
              value={diverInput}
              placeholder="Your name"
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
          description={historyMessage ?? 'Deletes every saved session and its photos.'}
          danger
          onClick={() => setShowDeleteHistory(true)}
        />
      </Group>

      <Group title="About">
        <Row
          icon={<Info size={20} />}
          iconTone="neutral"
          label="CCR Checklist"
          description={`Version ${APP_VERSION} (web). Your checklists, settings and history stay on this device.`}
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

      {restore && (
        <Modal
          title="Restore this backup?"
          onClose={() => !restoring && setRestore(null)}
          footer={
            <>
              <button className="btn" disabled={restoring} onClick={() => setRestore(null)}>
                Cancel
              </button>
              <button className="btn danger-solid" disabled={restoring} onClick={() => void doRestore()}>
                {restoring ? 'Restoring…' : 'Replace my data'}
              </button>
            </>
          }
        >
          <p>
            Backup from {new Date(restore.exportedAt).toLocaleString()} with {restore.files.length} file
            {restore.files.length === 1 ? '' : 's'}.
          </p>
          <p>Everything now on this device is replaced by the backup. Make a backup first if you want to keep it.</p>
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
            This will remove all saved checklist history, including any in-progress checklists shown in history. This
            cannot be undone.
          </p>
        </Modal>
      )}
    </>
  );
}
