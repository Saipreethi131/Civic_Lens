import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { usePolling } from '../hooks.js';
import Sign from '../components/Sign.jsx';

// Six signs in a pyramid (1, 2, 3). Positions are in units of one sign, so it scales with --ls.
const H = 1.06; // horizontal step
const V = 0.58; // vertical step (diamonds interlock)
const PYRAMID = [
  ['pothole', 'reported'],
  ['garbage', 'in_progress'], ['streetlight', 'closed'],
  ['drainage', 'reported'], ['water', 'in_progress'], ['other', 'closed'],
].map(([category, status], i) => {
  const row = i === 0 ? 0 : i < 3 ? 1 : 2;
  const first = row === 0 ? 0 : row === 1 ? 1 : 3;
  const n = row + 1;
  return { category, status, left: H * ((3 - n) / 2 + (i - first)), top: V * row };
});

const STEPS = [
  ['Snap a photo', 'Take a photo of the problem and drop a pin where it is.'],
  ['AI sorts it', 'AI reads the photo and suggests the category and how serious it is. You can change anything. If AI is unavailable, we say so.'],
  ['An officer fixes it', 'The report goes to the right department. An officer is assigned, starts work and adds an after photo.'],
  ['You confirm it', 'You see the before and after photos. It closes only when you, or someone who supported it, says it is fixed.'],
];

// Real totals from the reports API, one cheap request per status.
async function loadCounts() {
  const total = async (status) => (await api(`/reports?status=${status}&limit=1`)).total;
  const [reported, assigned, inProgress, closed] = await Promise.all(
    ['reported', 'assigned', 'in_progress', 'closed'].map(total),
  );
  return { open: reported + assigned, fixing: inProgress, fixed: closed };
}

function LiveCounts() {
  const { data } = usePolling(loadCounts, [], 60000);
  if (!data) return null; // hidden while loading and if the request fails
  const tiles = [
    [data.open, 'Open', 'pothole', 'reported'],
    [data.fixing, 'Being fixed', 'water', 'in_progress'],
    [data.fixed, 'Confirmed fixed', 'streetlight', 'closed'],
  ];
  return (
    <section className="band band-paper" aria-label="Live report counts">
      <div className="wrap">
        <ul className="live">
          {tiles.map(([n, label, category, status]) => (
            <li key={label}>
              <Sign category={category} status={status} size={48} />
              <span>
                <strong>{n}</strong>
                <span className="live-label">{label}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <main className="landing">
      <section className="band band-white hero-band">
        <div className="wrap hero">
          <div className="hero-copy">
            <h1 className="hero-title">See it. Snap it. Get it fixed.</h1>
            <p className="hero-lead">
              Photograph a civic problem. AI identifies it, the right department gets it, and it closes only when
              citizens confirm the fix.
            </p>
            <div className="hero-actions">
              <Link to="/report" className="btn btn-primary btn-large">Report an issue</Link>
              <Link to="/map" className="btn btn-ghost btn-large">View the map</Link>
            </div>
          </div>
          <div className="hero-signs" aria-hidden="true">
            {PYRAMID.map((s) => (
              <span key={s.category} className="hero-sign" style={{ left: `calc(var(--ls) * ${s.left})`, top: `calc(var(--ls) * ${s.top})` }}>
                <Sign category={s.category} status={s.status} size="var(--ls)" />
              </span>
            ))}
          </div>
        </div>
      </section>

      <LiveCounts />

      <section className="band band-white" aria-labelledby="how-title">
        <div className="wrap">
          <h2 id="how-title" className="band-title">How it works</h2>
          <ol className="steps">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <span className="step-diamond" aria-hidden="true"><b>{i + 1}</b></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="band band-dark" aria-labelledby="only-you">
        <div className="wrap only-you">
          <h2 id="only-you">Officials can&rsquo;t close your complaint. Only you can.</h2>
          <p>
            If the fix did not hold, reopen it with one tap and it goes straight back to the same officer.
          </p>
        </div>
      </section>

      <footer className="land-foot">
        <div className="wrap row between">
          <strong>CivicLens</strong>
          <nav className="row" aria-label="Footer">
            <Link to="/track">Track a report</Link>
            <Link to="/staff">Staff login</Link>
          </nav>
        </div>
      </footer>
    </main>
  );
}
