import { useState } from 'react';
import { Link } from 'react-router-dom';
import { timeAgo } from '../lib/constants.js';
import Sign from './Sign.jsx';
import { Dot, SampleTag, SeverityTag, StatusBadge, categoryName } from './ui.jsx';

// The real photo when there is one (and it loads), otherwise the category sign.
function Thumb({ report: r }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="thumb">
      {r.photo && !failed ? (
        <img src={r.photo} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <Sign category={r.category} status={r.status} size={52} />
      )}
    </span>
  );
}

/** One flat list row. Links to /track/:id, or is a plain row when asDiv. */
export default function ReportCard({ report: r, active = false, onHover, asDiv = false }) {
  const body = (
    <>
      <Thumb report={r} />
      <span className="item-body">
        <strong className="item-title">{r.title}</strong>
        <span className="item-tags">
          <StatusBadge status={r.status} />
          <SeverityTag severity={r.severity} />
          {r.isSample && <SampleTag />}
        </span>
        <span className="muted item-line">
          {r.address || categoryName(r.category)}
          <Dot />
          {timeAgo(r.createdAt)}
        </span>
        <span className="muted item-line">
          {r.id}
          {r.supporters > 0 && (
            <>
              <Dot />
              {r.supporters} {r.supporters === 1 ? 'supporter' : 'supporters'}
            </>
          )}
          {(r.viewer?.isReporter || r.viewer?.hasSupported) && (
            <>
              <Dot />
              {r.viewer.isReporter ? 'Yours' : 'You support this'}
            </>
          )}
        </span>
      </span>
    </>
  );
  if (asDiv) return <div className="item">{body}</div>;
  return (
    <Link
      to={`/track/${r.id}`}
      className={`item${active ? ' active' : ''}`}
      onMouseEnter={() => onHover?.(r.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      {body}
    </Link>
  );
}
