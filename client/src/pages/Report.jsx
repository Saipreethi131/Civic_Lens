import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Image as ImageIcon, Locate, Send, TriangleAlert, Info } from 'lucide-react';
import { api, ApiError } from '../api.js';
import { CATEGORIES, CATEGORY_LABEL, SEVERITIES, SEVERITY_LABEL } from '../lib/constants.js';
import { compressImage } from '../lib/image.js';
import MapPicker from '../components/MapPicker.jsx';
import ReportCard from '../components/ReportCard.jsx';
import Sign from '../components/Sign.jsx';
import { ErrorBox, Spinner } from '../components/ui.jsx';

const DEFAULT_POS = [17.385, 78.4867]; // Hyderabad; only a starting view, never sent unless the user sets a pin
const AI_FIELDS = ['title', 'description', 'category', 'severity'];

export default function Report() {
  const nav = useNavigate();
  const [photo, setPhoto] = useState(null); // { blob, url }
  const [photoError, setPhotoError] = useState('');
  const [note, setNote] = useState('');
  const [analysedNote, setAnalysedNote] = useState('');
  const [ai, setAi] = useState({ state: 'idle' }); // idle | loading | done | failed
  const [form, setForm] = useState({ title: '', description: '', category: 'pothole', severity: 'medium', address: '' });
  const [pos, setPos] = useState(DEFAULT_POS);
  const [hasPos, setHasPos] = useState(false);
  const [loc, setLoc] = useState('idle'); // idle | locating | gps | denied | unavailable
  const [submitting, setSubmitting] = useState(false);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState(null);
  const [dup, setDup] = useState(null);
  const [dupBusy, setDupBusy] = useState(false);

  const touched = useRef(new Set()); // fields the citizen edited; AI never overwrites these
  const moved = useRef(false); // citizen placed the pin themselves
  const analysisSeq = useRef(0);
  const urlRef = useRef(null);

  useEffect(() => () => urlRef.current && URL.revokeObjectURL(urlRef.current), []);

  const locate = useCallback(() => {
    if (!navigator.geolocation) return setLoc('unavailable');
    setLoc('locating');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (moved.current) return setLoc('gps');
        setPos([p.coords.latitude, p.coords.longitude]);
        setHasPos(true);
        setLoc('gps');
      },
      (err) => setLoc(err.code === 1 ? 'denied' : 'unavailable'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  }, []);
  useEffect(() => locate(), [locate]);

  const setField = (k, v) => {
    if (AI_FIELDS.includes(k)) touched.current.add(k);
    setForm((f) => ({ ...f, [k]: v }));
  };

  async function analyse(blob, noteText) {
    const seq = ++analysisSeq.current;
    setAi({ state: 'loading' });
    const fd = new FormData();
    fd.append('image', blob, 'photo.jpg');
    if (noteText.trim()) fd.append('note', noteText.trim());
    try {
      const data = await api('/analyse', { method: 'POST', body: fd });
      if (seq !== analysisSeq.current) return;
      setAnalysedNote(noteText);
      setAi({ state: 'done', data });
      setForm((f) => {
        const next = { ...f };
        for (const k of AI_FIELDS) if (!touched.current.has(k) && data[k]) next[k] = data[k];
        return next;
      });
    } catch (err) {
      if (seq === analysisSeq.current) setAi({ state: 'failed', error: err });
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    try {
      const blob = await compressImage(file);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(blob);
      setPhoto({ blob, url: urlRef.current });
      analyse(blob, note);
    } catch (err) {
      setPhotoError(err.message);
    }
  }

  const problems = {
    photo: !photo && 'Add a photo of the problem.',
    title: form.title.trim().length < 3 && 'Give it a short title (at least 3 characters).',
    description: form.description.trim().length < 10 && 'Describe the problem (at least 10 characters).',
    pos: !hasPos && 'Set the location: allow GPS, or drag the pin on the map.',
  };
  const invalid = Object.values(problems).some(Boolean);

  function submit(e) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (invalid) return;
    send(false);
  }

  // skipDuplicateCheck: the citizen has seen the nearby report and says theirs is different.
  async function send(skipDuplicateCheck) {
    const fd = new FormData();
    if (skipDuplicateCheck) fd.append('notDuplicate', 'true');
    fd.append('photo', photo.blob, 'photo.jpg');
    fd.append('title', form.title.trim());
    fd.append('description', form.description.trim());
    fd.append('category', form.category);
    fd.append('severity', form.severity);
    fd.append('lat', String(pos[0]));
    fd.append('lng', String(pos[1]));
    if (form.address.trim()) fd.append('address', form.address.trim());
    if (ai.state === 'done') fd.append('analysisId', ai.data.analysisId);
    setSubmitting(true);
    try {
      const created = await api('/reports', { method: 'POST', body: fd });
      nav(`/track/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.report) {
        setDup(err.data.report);
      } else if (err instanceof ApiError && /analysisId/.test(err.message)) {
        setAi({ state: 'failed', error: new ApiError('The photo analysis expired.', 400) });
        setError(new ApiError('The photo analysis expired. Press Send again to submit without it, or choose the photo again.', 400));
      } else {
        setError(err);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function supportExisting() {
    setDupBusy(true);
    try {
      await api(`/reports/${dup.id}/support`, { method: 'POST' });
      nav(`/track/${dup.id}`);
    } catch (err) {
      // Already supported, or it is your own report: still the right place to go.
      if (err instanceof ApiError && err.status === 409) return nav(`/track/${dup.id}`);
      setError(err);
      setDup(null);
    } finally {
      setDupBusy(false);
    }
  }

  const aiData = ai.state === 'done' ? ai.data : null;
  const noteChanged = photo && ai.state !== 'loading' && note.trim() !== analysedNote.trim();

  return (
    <main className="page narrow">
      <h1>Report an issue</h1>

      {dup && (
        <section className="card dup stack" aria-live="polite">
          <h2>This may already be reported</h2>
          <p>An open report of the same type is within 60 metres. Supporting it helps get it fixed sooner.</p>
          <ReportCard report={dup} asDiv />
          <div className="row">
            <button className="btn btn-primary" onClick={supportExisting} disabled={dupBusy}>
              {dupBusy ? 'Adding…' : 'Add my support'}
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => { setDup(null); setError(null); send(true); }}
              disabled={dupBusy || submitting}
            >
              Mine is different
            </button>
          </div>
        </section>
      )}

      {!dup && (
        <form className="stack" onSubmit={submit} noValidate>
          <section className="card stack">
            <h2>1. Photo</h2>
            {photo ? (
              <img className="photo-preview" src={photo.url} alt="Your photo of the problem" />
            ) : (
              <div className="photo-drop">
                <Camera size={32} aria-hidden="true" />
                <p>Add a clear photo of the problem</p>
              </div>
            )}
            <div className="row">
              <label className="btn btn-ghost">
                <Camera size={18} aria-hidden="true" /> Take photo
                <input type="file" accept="image/*" capture="environment" onChange={onFile} hidden />
              </label>
              <label className="btn btn-ghost">
                <ImageIcon size={18} aria-hidden="true" /> Choose photo
                <input type="file" accept="image/*" onChange={onFile} hidden />
              </label>
            </div>
            {photoError && <p className="field-err" role="alert">{photoError}</p>}
            {tried && problems.photo && <p className="field-err" role="alert">{problems.photo}</p>}

            <label className="field">
              <span>Note (optional)</span>
              <input
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                placeholder="English, हिन्दी or తెలుగు: what is wrong?"
              />
              <small>Helps the photo analysis. You can write in English, Hindi or Telugu.</small>
            </label>
            {noteChanged && (
              <button type="button" className="btn btn-ghost btn-small" onClick={() => analyse(photo.blob, note)}>
                Look at the photo again with this note
              </button>
            )}

            {ai.state === 'loading' && <Spinner label="Looking at your photo" />}
            {ai.state === 'failed' && (
              <div className="banner banner-warn" role="status">
                <TriangleAlert size={18} aria-hidden="true" />
                <p>Photo analysis is not available right now ({ai.error.message}). Please fill in the details yourself.</p>
              </div>
            )}
            {aiData?.source === 'keywords' && (
              <div className="banner banner-warn" role="status">
                <TriangleAlert size={18} aria-hidden="true" />
                <p>
                  Photo AI was unavailable. These suggestions come only from keywords in your note, not from your
                  photo. Please check them.
                </p>
              </div>
            )}
            {aiData?.source === 'gemini' && (
              <div className="banner banner-info" role="status">
                <Info size={18} aria-hidden="true" />
                <div>
                  <p><strong>AI suggestion.</strong> {aiData.reason}</p>
                  <div className="meter" aria-hidden="true"><i style={{ width: `${Math.round(aiData.confidence * 100)}%` }} /></div>
                  <p className="muted">Confidence {Math.round(aiData.confidence * 100)}%. You can change anything below.</p>
                </div>
              </div>
            )}
            {aiData?.isCivicIssue === false && (
              <div className="banner banner-warn" role="alert">
                <TriangleAlert size={18} aria-hidden="true" />
                <p>This photo does not look like a civic issue. You can still send it if you think it is one.</p>
              </div>
            )}
          </section>

          <section className="card stack">
            <h2>2. Details</h2>
            <div className="sign-field">
              <Sign category={form.category} status="reported" size={72} />
              <label className="field">
                <span>Category</span>
                <select value={form.category} onChange={(e) => setField('category', e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                </select>
              </label>
            </div>
            <label className="field">
              <span>How serious is it?</span>
              <select value={form.severity} onChange={(e) => setField('severity', e.target.value)}>
                {SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Title</span>
              <input value={form.title} maxLength={120} onChange={(e) => setField('title', e.target.value)} />
              {tried && problems.title && <div className="field-err" role="alert">{problems.title}</div>}
            </label>
            <label className="field">
              <span>Description</span>
              <textarea value={form.description} maxLength={2000} onChange={(e) => setField('description', e.target.value)} />
              {tried && problems.description && <div className="field-err" role="alert">{problems.description}</div>}
            </label>
            <label className="field">
              <span>Landmark or address (optional)</span>
              <input value={form.address} maxLength={300} onChange={(e) => setField('address', e.target.value)} />
            </label>
          </section>

          <section className="card stack">
            <h2>3. Location</h2>
            {loc === 'locating' && <Spinner label="Finding your location" />}
            {loc === 'denied' && (
              <div className="banner banner-warn" role="alert">
                <TriangleAlert size={18} aria-hidden="true" />
                <p>Location is blocked in your browser. Drag the pin, or tap the map, to mark where the problem is.</p>
              </div>
            )}
            {loc === 'unavailable' && (
              <div className="banner banner-warn" role="alert">
                <TriangleAlert size={18} aria-hidden="true" />
                <p>Could not get your location. Drag the pin, or tap the map, to mark where the problem is.</p>
              </div>
            )}
            {loc === 'gps' && !moved.current && <p className="muted">Using your current location. Drag the pin if it is off.</p>}
            <MapPicker
              position={pos}
              zoom={hasPos ? 17 : 12}
              onChange={(p) => { moved.current = true; setPos(p); setHasPos(true); }}
            />
            <div className="row between">
              <p className="muted">
                {hasPos ? `Pin at ${pos[0].toFixed(5)}, ${pos[1].toFixed(5)}` : 'No location set yet'}
              </p>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => { moved.current = false; locate(); }}>
                <Locate size={16} aria-hidden="true" /> Use my location
              </button>
            </div>
            {tried && problems.pos && <p className="field-err" role="alert">{problems.pos}</p>}
          </section>

          {error && <ErrorBox error={error} />}
          <button className="btn btn-primary btn-block" type="submit" disabled={submitting || ai.state === 'loading'}>
            <Send size={18} aria-hidden="true" /> {submitting ? 'Sending…' : 'Send report'}
          </button>
        </form>
      )}
    </main>
  );
}
