import { Loader, TriangleAlert } from 'lucide-react';
import { CATEGORY_LABEL, SEVERITY_LABEL, STATUS_COLOR, STATUS_LABEL } from '../lib/constants.js';

export function Spinner({ label = 'Loading' }) {
  return (
    <div className="center-note" role="status">
      <Loader className="spin" size={22} aria-hidden="true" /> {label}
    </div>
  );
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="banner banner-error" role="alert">
      <TriangleAlert size={18} aria-hidden="true" />
      <div>
        <p>{error?.message || 'Something went wrong.'}</p>
        {onRetry && <button className="btn btn-ghost btn-small" onClick={onRetry}>Try again</button>}
      </div>
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

export function StatusBadge({ status }) {
  return (
    <span className="badge" style={{ '--c': STATUS_COLOR[status] }}>
      <i aria-hidden="true" />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

// A spaced middle dot for meta lines (the font's own dot sits too close to the next word).
export const Dot = () => <span className="dot" aria-hidden="true">·</span>;

export const SampleTag = () => <span className="tag-sample">Sample</span>;
export const SeverityTag = ({ severity }) => <span className={`sev sev-${severity}`}>{SEVERITY_LABEL[severity]}</span>;
export const categoryName = (c) => CATEGORY_LABEL[c] ?? c;
