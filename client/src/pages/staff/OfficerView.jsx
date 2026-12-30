import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, CheckCircle2, Clock, Navigation, Play, ThumbsUp } from 'lucide-react';
import { api } from '../../api.js';
import { usePolling } from '../../hooks.js';
import { byUrgency, fmtDay } from '../../lib/constants.js';
import { compressImage } from '../../lib/image.js';
import Sign from '../../components/Sign.jsx';
import { Dot, Empty, ErrorBox, SampleTag, SeverityTag, Spinner, StatusBadge, categoryName } from '../../components/ui.jsx';

const directions = (r) => `https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}`;

function Job({ report: r, onChanged }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [fixing, setFixing] = useState(false);
  const [photo, setPhoto] = useState(null); // { blob, url }
  const [photoError, setPhotoError] = useState('');

  const overdue = new Date(r.dueAt) < new Date();

  async function start() {
    setBusy('start');
    setError(null);
    try {
      await api(`/reports/${r.id}/start`, { method: 'POST', auth: true });
      await onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    try {
      const blob = await compressImage(file);
      if (photo) URL.revokeObjectURL(photo.url);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      setPhotoError(err.message);
    }
  }

  async function resolve() {
    if (!photo) return setPhotoError('An after photo is required to mark this as fixed.');
    setBusy('resolve');
    setError(null);
    const fd = new FormData();
    fd.append('resolutionPhoto', photo.blob, 'after.jpg');
    try {
      await api(`/reports/${r.id}/resolve`, { method: 'POST', body: fd, auth: true });
      URL.revokeObjectURL(photo.url);
      setPhoto(null);
      setFixing(false);
      await onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <article className={`q-row q-officer${overdue ? ' late' : ''}`} aria-label={r.title}>
      <Sign category={r.category} status={r.status} size={44} />
      <div className="q-main">
        <h2><Link to={`/track/${r.id}`}>{r.title}</Link></h2>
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
        <p>{r.description}</p>
        <dl className="q-facts">
          <div><dt><Clock size={13} aria-hidden="true" /> Due</dt><dd className={overdue ? 'overdue' : ''}>{fmtDay(r.dueAt)}</dd></div>
          <div><dt><ThumbsUp size={13} aria-hidden="true" /> Supporters</dt><dd>{r.supporters}</dd></div>
        </dl>
        {r.photo && <img className="photo-preview job-photo" src={r.photo} alt="Photo of the problem" loading="lazy" />}
      </div>

      <div className="q-actions stack">
      <a className="btn btn-ghost btn-block" href={directions(r)} target="_blank" rel="noopener noreferrer">
        <Navigation size={18} aria-hidden="true" /> Directions in Google Maps
      </a>

      {r.status === 'assigned' && (
        <button className="btn btn-primary btn-block" onClick={start} disabled={!!busy}>
          <Play size={18} aria-hidden="true" /> {busy === 'start' ? 'Starting…' : 'Start work'}
        </button>
      )}

      {r.status === 'in_progress' && !fixing && (
        <button className="btn btn-primary btn-block" onClick={() => setFixing(true)}>
          <CheckCircle2 size={18} aria-hidden="true" /> Mark as fixed
        </button>
      )}
      {r.status === 'in_progress' && fixing && (
        <div className="stack">
          <p><strong>Add an after photo.</strong> It is required, and the citizen will see it next to the original.</p>
          {photo && <img className="photo-preview" src={photo.url} alt="Your after photo" />}
          <div className="row">
            <label className="btn btn-ghost">
              <Camera size={18} aria-hidden="true" /> {photo ? 'Retake' : 'Take photo'}
              <input type="file" accept="image/*" capture="environment" onChange={onFile} hidden />
            </label>
            <label className="btn btn-ghost">
              Choose from gallery
              <input type="file" accept="image/*" onChange={onFile} hidden />
            </label>
          </div>
          {photoError && <p className="field-err" role="alert">{photoError}</p>}
          <div className="row">
            <button className="btn btn-primary" onClick={resolve} disabled={!photo || !!busy}>
              {busy === 'resolve' ? 'Saving…' : 'Confirm: it is fixed'}
            </button>
            <button className="btn btn-ghost" onClick={() => { setFixing(false); setPhotoError(''); }} disabled={!!busy}>
              Cancel
            </button>
          </div>
        </div>
      )}
      </div>
      {error && <div className="q-error"><ErrorBox error={error} /></div>}
    </article>
  );
}

export default function OfficerView() {
  const { data, error, loading, reload } = usePolling(async () => {
    const items = [];
    for (let page = 1; page <= 5; page += 1) {
      const res = await api(`/staff/reports?limit=100&page=${page}`, { auth: true });
      items.push(...res.items);
      if (items.length >= res.total || res.items.length === 0) break;
    }
    return items;
  }, []);

  const { active, done } = useMemo(() => {
    const all = data ?? [];
    return {
      active: all.filter((r) => ['assigned', 'in_progress'].includes(r.status)).sort(byUrgency),
      done: all.filter((r) => !['assigned', 'in_progress'].includes(r.status)),
    };
  }, [data]);

  return (
    <div className="stack">
      {error && !data && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && !error && <Spinner label="Loading your jobs" />}
      {error && data && (
        <div className="banner banner-warn" role="status"><p>Could not refresh just now. Showing the last data we have.</p></div>
      )}
      {data && (
        <>
          <p className="muted">{active.length} {active.length === 1 ? 'job' : 'jobs'} for you, most urgent first.</p>
          {active.length === 0 ? (
            <Empty title="No jobs right now">New jobs assigned to you will appear here.</Empty>
          ) : (
            <div className="queue">
              {active.map((r) => <Job key={r.id} report={r} onChanged={reload} />)}
            </div>
          )}
          {done.length > 0 && (
            <details className="card">
              <summary><strong>Finished ({done.length})</strong></summary>
              <ul className="list" style={{ marginTop: 8 }}>
                {done.map((r) => (
                  <li key={r.id} className="row between">
                    <Link to={`/track/${r.id}`}>{r.title}</Link>
                    <StatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
