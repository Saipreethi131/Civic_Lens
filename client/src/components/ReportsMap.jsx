import { useEffect, useRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import L from 'leaflet';
import Sign from './Sign.jsx';
import { categoryName } from './ui.jsx';

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const HYDERABAD = [17.385, 78.4867];

// Map pins are the same road-sign diamonds used in lists and tracking.
function pinIcon(r) {
  const html = renderToStaticMarkup(<Sign category={r.category} status={r.status} size={42} />);
  return L.divIcon({ className: 'sign-pin', html, iconSize: [42, 42], iconAnchor: [21, 21], popupAnchor: [0, -20] });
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
    // The container's size can change after mount (layout, rotation): keep the tiles filling it.
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
    };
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

  return <div ref={el} className="map map-fill" role="application" aria-label="Map of reported issues" />;
}
