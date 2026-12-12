import type { ReactNode } from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { ChecklistSessionStatus } from '../lib/types';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" aria-hidden /> <span className="muted">{label}</span>
    </div>
  );
}

/** Large iOS-style page title with optional subtitle and trailing actions. */
export function PageHeader(props: { title: string; subtitle?: ReactNode; actions?: ReactNode; back?: string }) {
  return (
    <header className="page-header">
      {props.back && (
        <a className="back-link" href={props.back}>
          <ChevronRightFlipped /> Back
        </a>
      )}
      <div className="page-header-row">
        <h1>{props.title}</h1>
        {props.actions && <div className="page-actions">{props.actions}</div>}
      </div>
      {props.subtitle && <p className="page-subtitle">{props.subtitle}</p>}
    </header>
  );
}

function ChevronRightFlipped() {
  return <ChevronRight size={18} style={{ transform: 'scaleX(-1)' }} aria-hidden />;
}

export function EmptyState(props: { icon: ReactNode; title: string; body: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">{props.icon}</span>
      <strong>{props.title}</strong>
      <span className="muted">{props.body}</span>
      {props.children}
    </div>
  );
}

const STATUS_TEXT: Record<ChecklistSessionStatus, string> = {
  ongoing: 'Ongoing',
  completed: 'Completed',
  abandoned: 'Abandoned',
};

export function StatusPill({ status }: { status: ChecklistSessionStatus }) {
  return (
    <span className={`pill status-${status}`}>
      <span className="dot" aria-hidden />
      {STATUS_TEXT[status]}
    </span>
  );
}

export function ProgressBar({ completed, total, done }: { completed: number; total: number; done?: boolean }) {
  const percentage = total === 0 ? 0 : Math.round((completed / total) * 100);
  return (
    <div className={`progress ${done ? 'done' : ''}`} role="progressbar" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${percentage}%` }} />
    </div>
  );
}

/** A titled group of rows, like an iOS "inset grouped" table section. */
export function Group(props: { title?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="group">
      {props.title && <h2 className="group-title">{props.title}</h2>}
      <div className="group-body">{props.children}</div>
      {props.footer && <p className="group-footer">{props.footer}</p>}
    </section>
  );
}

/** One row in a Group: icon, label + description, trailing control. Renders as a link when `href` is set. */
export function Row(props: {
  icon?: ReactNode;
  iconTone?: 'accent' | 'success' | 'warning' | 'danger' | 'neutral';
  label: ReactNode;
  description?: ReactNode;
  trailing?: ReactNode;
  href?: string;
  external?: boolean;
  onClick?: () => void;
  chevron?: boolean;
  danger?: boolean;
}) {
  const content = (
    <>
      {props.icon && <span className={`row-icon tone-${props.iconTone ?? 'accent'}`}>{props.icon}</span>}
      <span className="row-text">
        <span className={`row-label ${props.danger ? 'danger-text' : ''}`}>{props.label}</span>
        {props.description && <span className="row-desc">{props.description}</span>}
      </span>
      {props.trailing && <span className="row-trailing">{props.trailing}</span>}
      {props.chevron && <ChevronRight size={18} className="row-chevron" aria-hidden />}
    </>
  );
  if (props.href) {
    return (
      <a
        className="list-row interactive"
        href={props.href}
        target={props.external ? '_blank' : undefined}
        rel={props.external ? 'noreferrer' : undefined}
      >
        {content}
      </a>
    );
  }
  if (props.onClick) {
    return (
      <button type="button" className="list-row interactive" onClick={props.onClick}>
        {content}
      </button>
    );
  }
  return <div className="list-row">{content}</div>;
}

export function Toggle(props: { checked: boolean; onChange(value: boolean): void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      className={`toggle ${props.checked ? 'on' : ''}`}
      onClick={() => props.onChange(!props.checked)}
    >
      <span />
    </button>
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: Array<{ value: T; label: ReactNode }>;
  onChange(value: T): void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          className={props.value === o.value ? 'active' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal(props: { title: string; children: ReactNode; footer: ReactNode; onClose(): void }) {
  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={props.title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{props.title}</h2>
          <button className="icon-btn" onClick={props.onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        <div className="modal-foot">{props.footer}</div>
      </div>
    </div>
  );
}

/** The app mark: a teal rounded square with a clipboard check. */
export function AppMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="app-mark">
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <path
        d="M12 8.5h8M11.5 10H10a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 10 25h12a1.5 1.5 0 0 0 1.5-1.5v-12A1.5 1.5 0 0 0 22 10h-1.5M12.5 18l2.5 2.5 4.5-5"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="12" y="7" width="8" height="4" rx="1.2" fill="none" stroke="#fff" strokeWidth="2" />
    </svg>
  );
}
