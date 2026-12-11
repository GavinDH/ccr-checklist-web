import type { ReactNode } from 'react';
import { RUN_STATUS_LABEL, type RunProgress } from '../lib/runFormat';
import type { AppSettings, RunStatus } from '../lib/types';
import { statusDef } from '../lib/runFormat';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <p className="muted loading">⏳ {label}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function RunStatusBadge({ status }: { status: RunStatus }) {
  return <span className={`badge run-${status}`}>{RUN_STATUS_LABEL[status]}</span>;
}

export function ProgressBar({ progress, settings }: { progress: RunProgress; settings: AppSettings }) {
  if (progress.total === 0) return null;
  const segments = Object.entries(progress.counts).filter(([id]) => id !== 'pending');
  return (
    <div className="progress" aria-label={`${progress.total - progress.pending} of ${progress.total} checked`}>
      {segments.map(([id, n]) => (
        <span
          key={id}
          style={{ width: `${(n / progress.total) * 100}%`, background: statusDef(settings, id).color }}
          title={`${statusDef(settings, id).label}: ${n}`}
        />
      ))}
    </div>
  );
}
