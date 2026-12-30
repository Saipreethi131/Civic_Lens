import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import { usePolling } from '../hooks.js';
import { FIXED, OPEN } from '../lib/constants.js';
import ReportCard from '../components/ReportCard.jsx';
import ReportsMap from '../components/ReportsMap.jsx';
import Sign from '../components/Sign.jsx';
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

const LEGEND = [
  ['reported', 'Waiting'],
  ['in_progress', 'In progress'],
  ['closed', 'Fixed'],
];

export default function Home() {
  const nav = useNavigate();
  const [filter, setFilter] = useState('open');
  const [active, setActive] = useState(null);
  const { data, error, loading, reload } = usePolling(() => api('/reports?limit=100'), []);

  const reports = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.key, reports.filter(f.test).length])),
    [reports],
  );
  const shown = useMemo(() => reports.filter(FILTERS.find((f) => f.key === filter).test), [reports, filter]);

  function select(id) {
    setActive(id);
    document.getElementById(`r-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  return (
    <main className="home">
      <div className="home-map">
        <ReportsMap reports={shown} fitKey={filter} onSelect={select} onOpen={(id) => nav(`/track/${id}`)} />
      </div>

      <aside className="home-panel" aria-label="Reports">
        <div className="panel-head">
          <h1 className="tagline">See it. Snap it. Get it fixed.</h1>
          <div className="counts" role="group" aria-label="Filter reports">
            {FILTERS.map((f) => (
              <button key={f.key} className="count" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                <strong>{data ? counts[f.key] : '–'}</strong>
                <span>{f.label}</span>
              </button>
            ))}
          </div>
          <div className="row between panel-tools">
            <ul className="legend" aria-label="Sign colours">
              {LEGEND.map(([status, label]) => (
                <li key={status}>
                  <Sign category="other" status={status} size={22} /> {label}
                </li>
              ))}
            </ul>
            <button className="btn btn-ghost btn-small" onClick={reload} aria-label="Refresh now">
              <RefreshCw size={16} aria-hidden="true" /> Refresh
            </button>
          </div>
        </div>

        {error && !data && <div className="panel-pad"><ErrorBox error={error} onRetry={reload} /></div>}
        {error && data && (
          <div className="panel-pad">
            <div className="banner banner-warn" role="status"><p>Could not refresh just now. Showing the last data we have.</p></div>
          </div>
        )}
        {loading && !data && !error && <Spinner label="Loading reports" />}

        {data && (
          <>
            {shown.length === 0 ? (
              <div className="panel-pad">
                <Empty title={EMPTY[filter][0]}>
                  {EMPTY[filter][1]} <Link to="/report">Report an issue</Link>
                </Empty>
              </div>
            ) : (
              <ul className="list">
                {shown.map((r) => (
                  <li key={r.id} id={`r-${r.id}`}>
                    <ReportCard report={r} active={active === r.id} />
                  </li>
                ))}
              </ul>
            )}
            {data.total > reports.length && (
              <p className="muted panel-pad">Showing the latest {reports.length} of {data.total} reports.</p>
            )}
          </>
        )}
      </aside>
    </main>
  );
}
