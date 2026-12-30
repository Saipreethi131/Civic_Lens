import { Link } from 'react-router-dom';
import { ThumbsUp } from 'lucide-react';
import { CATEGORY_ICON, STATUS_COLOR, fmtDay } from '../lib/constants.js';
import { SampleTag, SeverityTag, StatusBadge, categoryName } from './ui.jsx';

export default function ReportCard({ report: r, active = false, onHover, asDiv = false }) {
  const Icon = CATEGORY_ICON[r.category] ?? CATEGORY_ICON.other;
  const body = (
    <>
      <span className="cat-icon" style={{ '--c': STATUS_COLOR[r.status] }}>
        <Icon size={20} aria-hidden="true" />
      </span>
      <div>
        <h3>{r.title}</h3>
        <div className="report-meta">
          <StatusBadge status={r.status} />
          <SeverityTag severity={r.severity} />
          {r.isSample && <SampleTag />}
        </div>
        <p className="muted">
          {r.id} · {categoryName(r.category)} · {fmtDay(r.createdAt)}
          {r.address ? ` · ${r.address}` : ''}
        </p>
        <p className="muted">
          <ThumbsUp size={14} aria-hidden="true" /> {r.supporters} {r.supporters === 1 ? 'supporter' : 'supporters'}
          {r.viewer?.isReporter ? ' · Yours' : r.viewer?.hasSupported ? ' · You support this' : ''}
        </p>
      </div>
    </>
  );
  if (asDiv) return <div className="report-card">{body}</div>;
  return (
    <Link
      to={`/track/${r.id}`}
      className={`report-card${active ? ' active' : ''}`}
      onMouseEnter={() => onHover?.(r.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      {body}
    </Link>
  );
}
