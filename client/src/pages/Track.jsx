import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, CircleCheck, Clock, MapPin, Search, ThumbsUp } from 'lucide-react';
import { api } from '../api.js';
import { usePolling } from '../hooks.js';
import { OPEN, STATUS_COLOR, STATUS_LABEL, fmtDate, fmtDay } from '../lib/constants.js';
import ReportCard from '../components/ReportCard.jsx';
import Sign from '../components/Sign.jsx';
import { Empty, ErrorBox, SampleTag, SeverityTag, Spinner, StatusBadge, categoryName } from '../components/ui.jsx';

const ID_RE = /^CL-[A-HJ-NP-Z2-9]{6}$/;

/* ------------------------------------------------------------ search + mine */

function TrackHome() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [formError, setFormError] = useState('');
  const { data, error, loading, reload } = usePolling(() => api('/reports?limit=100'), []);
  const mine = (data?.items ?? []).filter((r) => r.viewer?.isReporter || r.viewer?.hasSupported);

  function go(e) {
    e.preventDefault();
    const id = q.trim().toUpperCase();
    if (!ID_RE.test(id)) return setFormError('A report ID looks like CL-ABC234 (CL- and 6 letters or digits).');
    setFormError('');
    nav(`/track/${id}`);
  }

  return (
    <main className="page narrow stack">
      <h1>Track a report</h1>
      <form className="card stack" onSubmit={go} noValidate>
        <label className="field">
          <span>Report ID</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="CL-ABC234" autoCapitalize="characters" autoComplete="off" />
          {formError && <div className="field-err" role="alert">{formError}</div>}
        </label>
        <button className="btn btn-primary" type="submit"><Search size={18} aria-hidden="true" /> Find report</button>
      </form>

      <section className="stack" aria-label="My reports">
        <h2>My reports</h2>
        {error && !data && <ErrorBox error={error} onRetry={reload} />}
        {loading && !data && !error && <Spinner label="Loading your reports" />}
        {data && mine.length === 0 && (
          <Empty title="No reports yet">
            Reports you file or support on this device appear here. <Link to="/report">Report an issue</Link>
          </Empty>
        )}
        <ul className="list">
          {mine.map((r) => <li key={r.id}><ReportCard report={r} /></li>)}
        </ul>
      </section>
    </main>
  );
}

/* ------------------------------------------------------------------ detail */

const TL_LABEL = { ...STATUS_LABEL, resolved: 'Marked fixed', reported: 'Reported' };
const actor = (t) => (t.by === 'citizen' ? 'Citizen' : t.by === 'admin' ? 'City admin' : t.by === 'officer' ? `Officer${t.department ? `, ${t.department}` : ''}` : 'System');

function Photo({ src, label }) {
  return (
    <figure>
      {src ? <img src={src} alt={label} loading="lazy" /> : <div className="photo-drop" style={{ aspectRatio: '4/3', minHeight: 0 }}>No photo</div>}
      <figcaption>{label}</figcaption>
    </figure>
  );
}

function TrackDetail({ id }) {
  const valid = ID_RE.test(id);
  const { data: r, error, loading, reload } = usePolling(() => (valid ? api(`/reports/${id}`) : Promise.reject(Object.assign(new Error('That is not a valid report ID.'), { status: 400 }))), [id]);
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);

  async function act(path, label) {
    setBusy(label);
    setActionError(null);
    try {
      await api(`/reports/${id}/${path}`, { method: 'POST' });
      await reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  }

  const back = (
    <p><Link to="/track"><ArrowLeft size={14} aria-hidden="true" /> All my reports</Link></p>
  );

  if (error && !r) {
    const notFound = error.status === 404 || error.status === 400;
    return (
      <main className="page narrow stack">
        {back}
        {notFound ? <Empty title="Report not found">{error.status === 404 ? `There is no report with the ID ${id}.` : error.message} Check the ID and try again.</Empty> : <ErrorBox error={error} onRetry={reload} />}
      </main>
    );
  }
  if (!r) return <main className="page narrow">{back}{loading && <Spinner label="Loading report" />}</main>;

  const isOpen = OPEN.includes(r.status);
  const involved = r.viewer?.isReporter || r.viewer?.hasSupported;
  const overdue = isOpen && new Date(r.dueAt) < new Date();
  const showCompare = ['resolved', 'closed'].includes(r.status) || r.resolutionPhoto;

  return (
    <main className="page narrow stack">
      {back}
      {error && (
        <div className="banner banner-warn" role="status"><p>Could not refresh just now. Showing the last data we have.</p></div>
      )}

      <section className="card stack">
        <div className="detail-head">
          <Sign category={r.category} status={r.status} size={64} label={`${categoryName(r.category)} sign`} />
          <div>
            <h1 style={{ marginBottom: 4 }}>{r.title}</h1>
            <div className="report-meta">
              <StatusBadge status={r.status} />
              <SeverityTag severity={r.severity} />
              {r.isSample && <SampleTag />}
              <span className="muted">{r.id}</span>
            </div>
          </div>
        </div>
        <p>{r.description}</p>

        {r.status === 'rejected' && (
          <div className="banner banner-error" role="status">
            <p><strong>This report was rejected.</strong> {r.rejectionReason}</p>
          </div>
        )}

        {!showCompare && r.photo && <img className="photo-preview" src={r.photo} alt="Photo of the problem" />}

        <dl className="facts">
          <dt><Building2 size={14} aria-hidden="true" /> Department</dt>
          <dd>{r.department}{r.assignedTo ? ' (an officer is assigned)' : ''}</dd>
          <dt>Category</dt><dd>{categoryName(r.category)}</dd>
          <dt><Clock size={14} aria-hidden="true" /> Target date</dt>
          <dd className={overdue ? 'overdue' : ''}>{fmtDay(r.dueAt)}{overdue ? ' (overdue)' : ''}</dd>
          <dt>Reported</dt><dd>{fmtDate(r.createdAt)}</dd>
          {r.address && (<><dt><MapPin size={14} aria-hidden="true" /> Where</dt><dd>{r.address}</dd></>)}
          <dt><ThumbsUp size={14} aria-hidden="true" /> Supporters</dt><dd>{r.supporters}</dd>
          {r.ai && (
            <>
              <dt>{r.ai.source === 'gemini' ? 'Photo AI' : 'Keyword guess'}</dt>
              <dd>{categoryName(r.ai.category)}, {r.ai.severity} ({Math.round(r.ai.confidence * 100)}% sure)</dd>
            </>
          )}
        </dl>

        {isOpen && (
          <div className="stack">
            {r.viewer?.isReporter && <p className="muted">You filed this report.</p>}
            {r.viewer?.hasSupported && <p className="muted"><CircleCheck size={14} aria-hidden="true" /> You support this report.</p>}
            {!involved && (
              <button className="btn btn-primary" disabled={!!busy} onClick={() => act('support', 'support')}>
                <ThumbsUp size={18} aria-hidden="true" /> {busy === 'support' ? 'Adding…' : 'Support this report'}
              </button>
            )}
          </div>
        )}
      </section>

      {showCompare && (
        <section className="card stack" aria-label="Before and after">
          <h2>Before and after</h2>
          <div className="compare">
            <Photo src={r.photo} label="Before" />
            <Photo src={r.resolutionPhoto} label="After" />
          </div>
        </section>
      )}

      {r.status === 'resolved' && (
        <section className="card stack" aria-live="polite">
          <h2>Is it really fixed?</h2>
          {involved ? (
            <>
              <p>The department says this is fixed. Compare the photos above and tell us what you see.</p>
              <div className="row">
                <button className="btn btn-primary" disabled={!!busy} onClick={() => act('confirm', 'confirm')}>
                  {busy === 'confirm' ? 'Saving…' : 'Yes, it is fixed'}
                </button>
                <button className="btn btn-danger" disabled={!!busy} onClick={() => act('reopen', 'reopen')}>
                  {busy === 'reopen' ? 'Saving…' : 'No, reopen it'}
                </button>
              </div>
            </>
          ) : (
            <p className="muted">Only the person who reported this, or someone who supports it, can confirm the fix or reopen it. Support it while it is open to get a say.</p>
          )}
        </section>
      )}
      {actionError && <ErrorBox error={actionError} />}

      <section className="card" aria-label="Progress">
        <h2>Progress</h2>
        <ol className="timeline">
          {r.timeline.map((t, i) => (
            <li key={`${t.status}-${i}`} style={{ '--c': STATUS_COLOR[t.status] }}>
              <strong>{TL_LABEL[t.status] ?? t.status}</strong>
              <div className="muted">{fmtDate(t.at)} · {actor(t)}</div>
              {t.note && <div>{t.note}</div>}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

export default function Track() {
  const { id } = useParams();
  return id ? <TrackDetail key={id} id={id.toUpperCase()} /> : <TrackHome />;
}
