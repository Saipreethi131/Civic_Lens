import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import { usePolling } from '../hooks.js';
import { FIXED, OPEN, STATUS_COLOR, STATUS_LABEL } from '../lib/constants.js';
import ReportCard from '../components/ReportCard.jsx';
import ReportsMap from '../components/ReportsMap.jsx';
import { Empty, ErrorBox, Spinner } from '../components/ui.jsx';

const FILTERS = [
  { key: 'open', label: 'Open', test: (r) => OPEN.includes(r.status) },
  { key: 'fixed', label: 'Fixed', test: (r) => FIXED.includes(r.status) },
  { key: 'mine', label: 'Mine', test: (r) => r.viewer?.isReporter || r.viewer?.hasSupported },
];

const EMPTY = {
  open: ['No open reports', 'Nothing is waiting to be fixed right now.'],
  fixed: ['Nothing fixed yet', 'Fixed reports will show up here.'],
  mine: ['You have not reported or supported anything yet', 'Reports you file or support will appear here.'],
};

export default function Home() {
  const nav = useNavigate();
  const [filter, setFilter] = useState('open');
  const [active, setActive] = useState(null);
  const { data, error, loading, reload } = usePolling(() => api('/reports?limit=100'), []);

  const reports = data?.items ?? [];
  const shown = useMemo(() => reports.filter(FILTERS.find((f) => f.key === filter).test), [reports, filter]);

  function select(id) {
    setActive(id);
    document.getElementById(`r-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  return (
    <main className="page">
      <div className="row between" style={{ marginBottom: 12 }}>
        <div className="tabs" role="group" aria-label="Filter reports">
          {FILTERS.map((f) => (
            <button key={f.key} className="tab" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
        <button className="btn btn-ghost btn-small" onClick={reload} aria-label="Refresh now">
          <RefreshCw size={16} aria-hidden="true" /> Refresh
        </button>
      </div>

      {error && !data && <ErrorBox error={error} onRetry={reload} />}
      {error && data && (
        <div className="banner banner-warn" role="status" style={{ marginBottom: 12 }}>
          <p>Could not refresh just now. Showing the last data we have.</p>
        </div>
      )}
      {loading && !data && !error && <Spinner label="Loading reports" />}

      {(data || (!loading && !error)) && (
        <div className="grid2 home">
          <div className="stack">
            <ReportsMap reports={shown} fitKey={filter} onSelect={select} onOpen={(id) => nav(`/track/${id}`)} />
            <ul className="row muted" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="Pin colours">
              {Object.keys(STATUS_COLOR).map((s) => (
                <li key={s} className="row" style={{ gap: 4 }}>
                  <i style={{ width: 10, height: 10, borderRadius: '50%', background: STATUS_COLOR[s], display: 'inline-block' }} />
                  {STATUS_LABEL[s]}
                </li>
              ))}
            </ul>
          </div>

          <section aria-label="Reports">
            {shown.length === 0 ? (
              <Empty title={EMPTY[filter][0]}>
                {EMPTY[filter][1]} <Link to="/report">Report an issue</Link>
              </Empty>
            ) : (
              <ul className="list">
                {shown.map((r) => (
                  <li key={r.id} id={`r-${r.id}`}>
                    <ReportCard report={r} active={active === r.id} />
                  </li>
                ))}
              </ul>
            )}
            {data?.total > reports.length && (
              <p className="muted">Showing the latest {reports.length} of {data.total} reports.</p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
