import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { EllipsisVertical, ThumbsUp } from 'lucide-react';
import { api } from '../../api.js';
import { usePolling } from '../../hooks.js';
import { DEPARTMENT_LIST, OPEN, STATUS_COLOR, STATUS_LABEL, byUrgency } from '../../lib/constants.js';
import Sign from '../../components/Sign.jsx';
import { Dot, Empty, ErrorBox, Spinner, categoryName } from '../../components/ui.jsx';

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

// The admin cares about who acts next, so "resolved" reads as waiting on the citizen here.
const ADMIN_STATUS = { ...STATUS_LABEL, resolved: 'Waiting for citizen' };

const HOUR = 3600 * 1000;
function span(ms) {
  const hours = ms / HOUR;
  if (hours < 1) return 'under 1 h';
  if (hours < 24) return `${Math.floor(hours)} h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}
function dueInfo(r) {
  if (!OPEN.includes(r.status)) return null;
  const ms = new Date(r.dueAt).getTime() - Date.now();
  return ms < 0 ? { late: true, text: `Overdue by ${span(-ms)}` } : { late: false, text: `Due in ${span(ms)}` };
}

/** Small three-dot menu: opens on click, arrow keys move, Escape closes and returns focus. */
function MoreMenu({ label, items, disabled }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    wrap.current.querySelector('[role="menuitem"]')?.focus();
    const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const els = [...wrap.current.querySelectorAll('[role="menuitem"]')];
    const i = els.indexOf(document.activeElement);
    els[(i + (e.key === 'ArrowDown' ? 1 : els.length - 1)) % els.length]?.focus();
  }

  return (
    <div className="more" ref={wrap} onKeyDown={onKeyDown} onBlur={(e) => { if (!wrap.current.contains(e.relatedTarget)) setOpen(false); }}>
      <button
        ref={button}
        type="button"
        className="more-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        <EllipsisVertical size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="more-menu" role="menu" aria-label={label}>
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={it.danger ? 'danger' : ''}
              onClick={() => { setOpen(false); it.onSelect(); }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ report: r, officers, onChanged }) {
  const [panel, setPanel] = useState(null); // 'assign' | 'reject' | null
  const [officerId, setOfficerId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const isOpen = OPEN.includes(r.status);
  const canReject = ['reported', 'assigned'].includes(r.status);
  const choices = officers.filter((o) => o.department === r.department);
  const current = r.assignedTo?.id;
  const due = dueInfo(r);
  const unassigned = isOpen && !current;

  async function run(kind, path, body) {
    setBusy(kind);
    setError(null);
    try {
      await api(`/reports/${r.id}/${path}`, { method: 'POST', body, auth: true });
      setPanel(null);
      setOfficerId('');
      setReason('');
      await onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  const menu = [];
  if (isOpen && current && choices.length > 1) menu.push({ label: 'Reassign', onSelect: () => { setPanel('assign'); setError(null); } });
  if (canReject) menu.push({ label: 'Reject…', danger: true, onSelect: () => { setPanel('reject'); setError(null); } });

  const cancel = () => { setPanel(null); setOfficerId(''); setReason(''); };

  return (
    <article className="arow" aria-label={r.title}>
      <span className="c-sign">
        <Sign category={r.category} status={r.status} size={44} label={categoryName(r.category)} />
      </span>

      <div className="c-title">
        <div className="a-titleline">
          <Link to={`/track/${r.id}`}>{r.title}</Link>
          {(r.severity === 'high' || r.severity === 'critical') && (
            <strong className={`a-sev a-sev-${r.severity}`}>{r.severity === 'high' ? 'High' : 'Critical'}</strong>
          )}
          {r.supporters > 0 && (
            <span className="a-sup" aria-label={`${r.supporters} supporters`}>
              <ThumbsUp size={12} aria-hidden="true" /> {r.supporters}
            </span>
          )}
          {r.isSample && <span className="a-sample">Sample</span>}
        </div>
        <p className="muted a-line">
          {r.address && <>{r.address}<Dot /></>}
          {r.id}
          {r.status === 'rejected' && r.rejectionReason && <><Dot />Rejected: {r.rejectionReason}</>}
        </p>
      </div>

      <div className="c-status">
        <span className="badge" style={{ '--c': STATUS_COLOR[r.status] }}>
          <i aria-hidden="true" />
          {ADMIN_STATUS[r.status] ?? r.status}
        </span>
      </div>

      <div className={`c-due${due?.late ? ' late' : ''}`}>{due ? due.text : ''}</div>

      <div className="c-officer">{r.assignedTo?.name ?? (isOpen ? <span className="muted">Unassigned</span> : '')}</div>

      <div className="c-action">
        {unassigned && (
          <button
            type="button"
            className="btn btn-primary btn-small"
            aria-expanded={panel === 'assign'}
            disabled={!!busy}
            onClick={() => { setPanel(panel === 'assign' ? null : 'assign'); setError(null); }}
          >
            Assign
          </button>
        )}
        {menu.length > 0 && <MoreMenu label={`More actions for ${r.id}`} items={menu} disabled={!!busy} />}
      </div>

      {panel === 'assign' && (
        <div className="a-panel">
          {choices.length === 0 ? (
            <p className="muted">No active officer in {r.department}.</p>
          ) : (
            <>
              <label className="field">
                <span className="sr-only">Officer for {r.id}</span>
                <select value={officerId} onChange={(e) => setOfficerId(e.target.value)} aria-label={`Officer for ${r.id}`}>
                  <option value="">{current ? 'Reassign to…' : 'Choose an officer…'}</option>
                  {choices.map((o) => (
                    <option key={o.id} value={o.id} disabled={o.id === current}>
                      {o.name}{o.id === current ? ' (current)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={!officerId || !!busy}
                onClick={() => run('assign', 'assign', { officerId })}
              >
                {busy === 'assign' ? 'Saving…' : 'Confirm'}
              </button>
            </>
          )}
          <button type="button" className="btn btn-ghost btn-small" onClick={cancel} disabled={!!busy}>Cancel</button>
        </div>
      )}

      {panel === 'reject' && (
        <div className="a-panel a-reject">
          <label className="field">
            <span>Reason for rejecting (shown to the citizen)</span>
            <textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
            {reason.length > 0 && reason.trim().length < 3 && <div className="field-err">At least 3 characters.</div>}
          </label>
          <div className="row">
            <button
              type="button"
              className="btn btn-danger btn-small"
              disabled={reason.trim().length < 3 || !!busy}
              onClick={() => run('reject', 'reject', { reason: reason.trim() })}
            >
              {busy === 'reject' ? 'Rejecting…' : 'Reject report'}
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={cancel} disabled={!!busy}>Cancel</button>
          </div>
        </div>
      )}

      {error && <div className="a-error"><ErrorBox error={error} /></div>}
    </article>
  );
}

function Group({ title, rows, officers, onChanged, collapsed = false, openByDefault = false }) {
  if (rows.length === 0) return null;
  const list = (
    <div className="arows">
      {rows.map((r) => <Row key={r.id} report={r} officers={officers} onChanged={onChanged} />)}
    </div>
  );
  if (collapsed) {
    return (
      <details className="agroup" key={String(openByDefault)} open={openByDefault}>
        <summary className="g-head">{title} <span className="g-count">{rows.length}</span></summary>
        {list}
      </details>
    );
  }
  return (
    <section className="agroup" aria-label={title}>
      <h2 className="g-head">{title} <span className="g-count">{rows.length}</span></h2>
      {list}
    </section>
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
    return list.sort(byUrgency); // most urgent first; groups below keep this order
  }, [data, dept, status]);

  const groups = useMemo(() => {
    const open = shown.filter((r) => OPEN.includes(r.status));
    return {
      assigning: open.filter((r) => !r.assignedTo),
      progress: open.filter((r) => r.assignedTo),
      waiting: shown.filter((r) => r.status === 'resolved'),
      finished: shown.filter((r) => ['closed', 'rejected'].includes(r.status)),
    };
  }, [shown]);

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
            <>
              <Group title="Needs assigning" rows={groups.assigning} officers={data.officers} onChanged={reload} />
              <Group title="In progress" rows={groups.progress} officers={data.officers} onChanged={reload} />
              <Group title="Waiting for citizen" rows={groups.waiting} officers={data.officers} onChanged={reload} />
              <Group title="Finished" rows={groups.finished} officers={data.officers} onChanged={reload} collapsed openByDefault={status === 'closed' || status === 'rejected'} />
            </>
          )}
        </>
      )}
    </div>
  );
}
