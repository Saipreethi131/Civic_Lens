import { useEffect, useRef } from 'react';
import L from 'leaflet';

const OSM = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/** OpenStreetMap with one draggable pin. Click the map or drag the pin to set the location. */
export default function MapPicker({ position, onChange, zoom = 17 }) {
  const el = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const m = L.map(el.current, { center: position, zoom });
    L.tileLayer(OSM, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(m);
    const icon = L.divIcon({ className: '', html: '<div class="pin-drag"></div>', iconSize: [30, 30], iconAnchor: [15, 15] });
    const mk = L.marker(position, { draggable: true, icon, keyboard: true, title: 'Drag to the exact spot' }).addTo(m);
    mk.on('dragend', () => {
      const p = mk.getLatLng();
      onChangeRef.current([p.lat, p.lng]);
    });
    m.on('click', (e) => {
      mk.setLatLng(e.latlng);
      onChangeRef.current([e.latlng.lat, e.latlng.lng]);
    });
    map.current = m;
    marker.current = mk;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      m.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow position changes made elsewhere (e.g. GPS arrives).
  useEffect(() => {
    const cur = marker.current?.getLatLng();
    if (!cur || (Math.abs(cur.lat - position[0]) < 1e-9 && Math.abs(cur.lng - position[1]) < 1e-9)) return;
    marker.current.setLatLng(position);
    map.current.setView(position, Math.max(map.current.getZoom(), zoom));
  }, [position, zoom]);

  return <div ref={el} className="map" role="application" aria-label="Map: drag the pin to the problem location" />;
}
