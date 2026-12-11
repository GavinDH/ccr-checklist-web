import type { ReactNode } from 'react';
import type { ChecklistSessionStatus } from '../lib/types';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" aria-hidden /> <span className="muted">{label}</span>
    </div>
  );
}

export function EmptyState({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <span className="muted">{body}</span>
      {children}
    </div>
  );
}

export function StatusBadge({ status }: { status: ChecklistSessionStatus }) {
  return <span className={`badge status-${status}`}>{status}</span>;
}

export function ProgressSummary({ completed, total }: { completed: number; total: number }) {
  const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);
  return (
    <div className="progress-summary">
      <div className="row spread">
        <strong>Progress</strong>
        <span className="muted">
          {completed}/{total} checks
        </span>
      </div>
      <div className="progress" role="progressbar" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${percentage}%` }} />
      </div>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange(value: boolean): void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`toggle ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function Modal({
  title,
  children,
  footer,
  onClose,
}: {
  title: string;
  children: ReactNode;
  footer: ReactNode;
  onClose(): void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row spread">
          <h2>{title}</h2>
          <button className="btn small ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="stack">{children}</div>
        <div className="row end">{footer}</div>
      </div>
    </div>
  );
}
