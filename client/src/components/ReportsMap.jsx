import { useEffect, useRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import L from 'leaflet';
import { CATEGORY_ICON, STATUS_COLOR } from '../lib/constants.js';
import { categoryName } from './ui.jsx';

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const HYDERABAD = [17.385, 78.4867];

function pinIcon(r) {
  const Icon = CATEGORY_ICON[r.category] ?? CATEGORY_ICON.other;
  const svg = renderToStaticMarkup(<Icon size={18} color="#fff" aria-hidden="true" />);
  return L.divIcon({
    className: '',
    html: `<div class="pin" style="--c:${STATUS_COLOR[r.status]}">${svg}</div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16],
  });
}

// Popup built from DOM nodes so report text is never parsed as HTML.
function popupNode(r, onOpen) {
  const box = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = r.title;
  const sub = document.createElement('div');
  sub.textContent = `${categoryName(r.category)}${r.isSample ? ' · Sample' : ''}`;
  const link = document.createElement('a');
  link.href = `/track/${r.id}`;
  link.textContent = `Open ${r.id}`;
  link.addEventListener('click', (e) => {
    e.preventDefault();
    onOpen(r.id);
  });
  box.append(title, sub, link);
  return box;
}

/** All reports as category pins coloured by status. `fitKey` changes => zoom to fit the pins. */
export default function ReportsMap({ reports, fitKey, onSelect, onOpen }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const lastFit = useRef(null);
  const cb = useRef({ onSelect, onOpen });
  cb.current = { onSelect, onOpen };

  useEffect(() => {
    const m = L.map(el.current, { center: HYDERABAD, zoom: 11 });
    L.tileLayer(OSM, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => m.remove();
  }, []);

  useEffect(() => {
    const group = layer.current;
    group.clearLayers();
    const pts = [];
    for (const r of reports) {
      const ll = [r.lat, r.lng];
      pts.push(ll);
      L.marker(ll, { icon: pinIcon(r), title: `${r.title}${r.isSample ? ' (Sample)' : ''}`, keyboard: true })
        .bindPopup(popupNode(r, (id) => cb.current.onOpen(id)))
        .on('click', () => cb.current.onSelect(r.id))
        .addTo(group);
    }
    if (pts.length && lastFit.current !== fitKey) {
      map.current.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
      lastFit.current = fitKey;
    }
  }, [reports, fitKey]);

  return <div ref={el} className="map tall" role="application" aria-label="Map of reported issues" />;
}
