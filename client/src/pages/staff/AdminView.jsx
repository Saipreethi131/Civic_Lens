import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Clock, ThumbsUp, UserCheck, XCircle } from 'lucide-react';
import { api } from '../../api.js';
import { usePolling } from '../../hooks.js';
import { DEPARTMENT_LIST, OPEN, STATUS_LABEL, byUrgency, fmtDay } from '../../lib/constants.js';
import Sign from '../../components/Sign.jsx';
import { Dot, Empty, ErrorBox, SampleTag, SeverityTag, Spinner, StatusBadge, categoryName } from '../../components/ui.jsx';

// Pull every page (100 per request) so urgency sorting and filters cover all reports.
async function loadAll() {
  const items = [];
  for (let page = 1; page <= 10; page += 1) {
    const res = await api(`/staff/reports?limit=100&page=${page}`, { auth: true });
    items.push(...res.items);
    if (items.length >= res.total || res.items.length === 0) break;
  }
  return items;
}

const STATS = [
  ['open', 'Open'],
  ['unassigned', 'Unassigned'],
  ['overdue', 'Overdue'],
  ['awaitingCitizen', 'Awaiting citizen'],
];

function Job({ report: r, officers, onChanged }) {
  const [officerId, setOfficerId] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const isOpen = OPEN.includes(r.status);
  const overdue = isOpen && new Date(r.dueAt) < new Date();
  const canReject = ['reported', 'assigned'].includes(r.status);
  const choices = officers.filter((o) => o.department === r.department);
  const current = r.assignedTo?.id;

  async function run(kind, path, body) {
    setBusy(kind);
    setError(null);
    try {
      await api(`/reports/${r.id}/${path}`, { method: 'POST', body, auth: true });
      setOfficerId('');
      setRejecting(false);
      setReason('');
      await onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className={`q-row${overdue ? ' late' : ''}`} aria-label={r.title}>
      <Sign category={r.category} status={r.status} size={44} />
      <div className="q-main">
        <h3><Link to={`/track/${r.id}`}>{r.title}</Link></h3>
        <div className="item-tags">
          <StatusBadge status={r.status} />
          <SeverityTag severity={r.severity} />
          {overdue && <span className="sev sev-critical">Overdue</span>}
          {r.isSample && <SampleTag />}
        </div>
        <p className="muted q-line">
          {r.id}<Dot />{categoryName(r.category)}
          {r.address && <><Dot />{r.address}</>}
        </p>
        <dl className="q-facts">
          <div><dt><Building2 size={13} aria-hidden="true" /> Department</dt><dd>{r.department}</dd></div>
          <div><dt><Clock size={13} aria-hidden="true" /> Due</dt><dd className={overdue ? 'overdue' : ''}>{fmtDay(r.dueAt)}</dd></div>
          <div><dt><ThumbsUp size={13} aria-hidden="true" /> Supporters</dt><dd>{r.supporters}</dd></div>
          <div><dt><UserCheck size={13} aria-hidden="true" /> Officer</dt><dd>{r.assignedTo?.name ?? 'Not assigned'}</dd></div>
        </dl>
        {r.status === 'rejected' && r.rejectionReason && <p className="muted q-line">Rejected: {r.rejectionReason}</p>}
        {r.status === 'resolved' && <p className="muted q-line">Fixed by the department. Waiting for the citizen to confirm.</p>}
      </div>

      {isOpen && (
        <div className="q-actions stack">
          {choices.length === 0 ? (
            <p className="muted">No active officer in {r.department}.</p>
          ) : (
            <div className="row">
              <label className="field" style={{ flex: 1, minWidth: 180 }}>
                <span className="sr-only">Officer for {r.id}</span>
                <select value={officerId} onChange={(e) => setOfficerId(e.target.value)} aria-label={`Officer for ${r.id}`}>
                  <option value="">{current ? 'Reassign to…' : 'Assign to…'}</option>
                  {choices.map((o) => (
                    <option key={o.id} value={o.id} disabled={o.id === current}>
                      {o.name}{o.id === current ? ' (current)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn btn-primary"
                disabled={!officerId || !!busy}
                onClick={() => run('assign', 'assign', { officerId })}
              >
                {busy === 'assign' ? 'Saving…' : current ? 'Reassign' : 'Assign'}
              </button>
            </div>
          )}

          {canReject && !rejecting && (
            <button className="btn btn-danger btn-small" onClick={() => setRejecting(true)} disabled={!!busy}>
              <XCircle size={16} aria-hidden="true" /> Reject…
            </button>
          )}
          {canReject && rejecting && (
            <div className="stack">
              <label className="field">
                <span>Reason for rejecting (shown to the citizen)</span>
                <textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
                {reason.length > 0 && reason.trim().length < 3 && <div className="field-err">At least 3 characters.</div>}
              </label>
              <div className="row">
                <button
                  className="btn btn-danger"
                  disabled={reason.trim().length < 3 || !!busy}
                  onClick={() => run('reject', 'reject', { reason: reason.trim() })}
                >
                  {busy === 'reject' ? 'Rejecting…' : 'Reject report'}
                </button>
                <button className="btn btn-ghost" onClick={() => { setRejecting(false); setReason(''); }} disabled={!!busy}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <div className="q-error"><ErrorBox error={error} /></div>}
    </article>
  );
}

export default function AdminView() {
  const [dept, setDept] = useState('all');
  const [status, setStatus] = useState('all');
  const { data, error, loading, reload } = usePolling(async () => {
    const [stats, officers, reports] = await Promise.all([
      api('/staff/stats', { auth: true }),
      api('/staff/officers', { auth: true }),
      loadAll(),
    ]);
    return { stats, officers: officers.items, reports };
  }, []);

  const shown = useMemo(() => {
    const list = (data?.reports ?? []).filter(
      (r) => (dept === 'all' || r.department === dept) && (status === 'all' || r.status === status),
    );
    return list.sort(byUrgency);
  }, [data, dept, status]);

  return (
    <div className="stack">
      {error && !data && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && !error && <Spinner label="Loading reports" />}
      {error && data && (
        <div className="banner banner-warn" role="status"><p>Could not refresh just now. Showing the last data we have.</p></div>
      )}

      {data && (
        <>
          <section className="stats" aria-label="Summary">
            {STATS.map(([key, label]) => (
              <div key={key} className={`stat${key === 'overdue' && data.stats[key] > 0 ? ' stat-alert' : ''}`}>
                <strong>{data.stats[key]}</strong>
                <span>{label}</span>
              </div>
            ))}
          </section>

          <section className="card">
            <div className="row">
              <label className="field" style={{ flex: 1, minWidth: 160 }}>
                <span>Department</span>
                <select value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value="all">All departments</option>
                  {DEPARTMENT_LIST.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <label className="field" style={{ flex: 1, minWidth: 160 }}>
                <span>Status</span>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="all">All statuses</option>
                  {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>
              {shown.length} of {data.reports.length} reports, most urgent first: overdue, then severity, then supporters.
            </p>
          </section>

          {shown.length === 0 ? (
            <Empty title="No reports match">Try a different department or status.</Empty>
          ) : (
            <div className="queue">
              {shown.map((r) => <Job key={r.id} report={r} officers={data.officers} onChanged={reload} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
