'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Fix default icon paths to use local copies (no CDN)
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: '/leaflet/marker-icon-2x.png',
  iconUrl: '/leaflet/marker-icon.png',
  shadowUrl: '/leaflet/marker-shadow.png',
});

type Props = {
  lat: number;
  lng: number;
  updatedAt: string | null;
  label?: string;
};

export default function TrackingMap({ lat, lng, updatedAt, label }: Props) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [isStale, setIsStale] = useState(false);

  // Initialize map on mount
  useEffect(() => {
    if (!mapRef.current || mapInstanceRef.current) return;
    const map = L.map(mapRef.current).setView([lat, lng], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    const marker = L.marker([lat, lng]).addTo(map);
    if (label) marker.bindPopup(label).openPopup();
    mapInstanceRef.current = map;
    markerRef.current = marker;
    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update marker when lat/lng change
  useEffect(() => {
    if (markerRef.current && mapInstanceRef.current) {
      markerRef.current.setLatLng([lat, lng]);
      mapInstanceRef.current.panTo([lat, lng]);
    }
  }, [lat, lng]);

  // Stale check every 5s
  useEffect(() => {
    const checkStale = () => {
      if (!updatedAt) { setIsStale(false); return; }
      setIsStale(Date.now() - new Date(updatedAt).getTime() > 30_000);
    };
    checkStale();
    const id = window.setInterval(checkStale, 5000);
    return () => window.clearInterval(id);
  }, [updatedAt]);

  return (
    <div>
      {isStale && (
        <div className="mb-2 rounded-lg bg-red-900/30 px-3 py-2 text-sm text-red-400">
          Ubicación desactualizada — el repartidor puede estar fuera de cobertura.
        </div>
      )}
      <div ref={mapRef} style={{ height: '300px', width: '100%' }} className="rounded-lg overflow-hidden" />
    </div>
  );
}
