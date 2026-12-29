import React, { useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import { Crosshair, Link2, MapPin, Search } from 'lucide-react';
import { apiRequest } from '../api/client';
import { lookupPakistanCityCoords, parseCoordsFromInput } from '../shared/geo';

export interface GeocodeResult {
  displayName: string;
  lat: number;
  lng: number;
  city?: string;
}

interface BranchLocationPickerProps {
  city: string;
  address: string;
  latitude: string;
  longitude: string;
  onChange: (next: { latitude: string; longitude: string; city?: string }) => void;
  labelPrefix?: string;
}

export const BranchLocationPicker: React.FC<BranchLocationPickerProps> = ({
  city,
  address,
  latitude,
  longitude,
  onChange,
  labelPrefix = 'Branch Map Pin',
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const [mapsLinkInput, setMapsLinkInput] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const parsedLat = Number.parseFloat(latitude);
  const parsedLng = Number.parseFloat(longitude);
  const hasValidPin =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const fallbackCenter = lookupPakistanCityCoords(city) ?? { lat: 32.0836, lng: 72.6711 };
  const mapCenter = hasValidPin ? { lat: parsedLat, lng: parsedLng } : fallbackCenter;

  const handleGeocode = async () => {
    const query = [address, city, 'Pakistan'].filter((v) => v.trim()).join(', ');
    if (!query.trim()) {
      setStatusMsg({ kind: 'err', text: 'Enter a city or address first to auto-locate.' });
      return;
    }
    setBusy(true);
    setStatusMsg(null);
    setResults([]);
    try {
      const data = await apiRequest<{ results: GeocodeResult[]; source: string }>(
        `/api/geo/geocode?q=${encodeURIComponent(query)}`
      );
      if (data.results && data.results.length > 0) {
        setResults(data.results);
        const top = data.results[0];
        onChange({
          latitude: top.lat.toFixed(6),
          longitude: top.lng.toFixed(6),
          city: city.trim() ? undefined : top.city,
        });
        setStatusMsg({
          kind: 'ok',
          text: `Pinned via ${data.source === 'nominatim' ? 'live geocoding' : 'Pakistan city directory'}: ${top.lat.toFixed(5)}, ${top.lng.toFixed(5)}.`,
        });
      } else {
        setStatusMsg({
          kind: 'err',
          text: 'No exact match found. Paste a Google Maps link or click the map below to set the pin.',
        });
      }
    } catch {
      const local = lookupPakistanCityCoords(city);
      if (local) {
        onChange({
          latitude: local.lat.toFixed(6),
          longitude: local.lng.toFixed(6),
        });
        setStatusMsg({
          kind: 'ok',
          text: `Set approximate center for ${city}. Drag/click the map or paste a Google Maps link for exact placement.`,
        });
      } else {
        setStatusMsg({
          kind: 'err',
          text: 'Geocoding unavailable right now. Enter coordinates manually or paste a Google Maps link.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleParseMapsLink = () => {
    const parsed = parseCoordsFromInput(mapsLinkInput);
    if (!parsed) {
      setStatusMsg({
        kind: 'err',
        text: 'Could not extract coordinates. Paste a full Google Maps URL (containing @lat,lng or ?q=lat,lng) or "32.0836, 72.6711".',
      });
      return;
    }
    onChange({
      latitude: parsed.lat.toFixed(6),
      longitude: parsed.lng.toFixed(6),
    });
    setMapsLinkInput('');
    setStatusMsg({
      kind: 'ok',
      text: `Extracted exact pin (${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)}).`,
    });
  };

  const handleUseDeviceGps = () => {
    if (!navigator.geolocation) {
      setStatusMsg({ kind: 'err', text: 'Geolocation is not supported on this device/browser.' });
      return;
    }
    setBusy(true);
    setStatusMsg({ kind: 'ok', text: 'Acquiring device GPS coordinates...' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        onChange({ latitude: lat, longitude: lng });
        setStatusMsg({
          kind: 'ok',
          text: `Captured device GPS (±${Math.round(pos.coords.accuracy)}m): ${lat}, ${lng}.`,
        });
      },
      (err) => {
        setBusy(false);
        setStatusMsg({
          kind: 'err',
          text: `GPS failed: ${err.message}. Try Auto-Geocode or paste a Google Maps link.`,
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${(
    mapCenter.lng - 0.03
  ).toFixed(5)}%2C${(mapCenter.lat - 0.02).toFixed(5)}%2C${(
    mapCenter.lng + 0.03
  ).toFixed(5)}%2C${(mapCenter.lat + 0.02).toFixed(5)}&layer=mapnik&marker=${mapCenter.lat.toFixed(
    6
  )}%2C${mapCenter.lng.toFixed(6)}`;

  return (
    <div className="sm:col-span-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
          <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{labelPrefix} (Exact Map Coordinates)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGeocode()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Search className="w-3 h-3" /> {busy ? 'Locating...' : 'Auto-Geocode City/Address'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleUseDeviceGps}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Crosshair className="w-3 h-3" /> Use Device GPS
          </button>
        </div>
      </div>

      {/* Paste Google Maps Link or Raw Lat, Lng */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={mapsLinkInput}
            onChange={(e) => setMapsLinkInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleParseMapsLink();
              }
            }}
            placeholder="Paste Google Maps link or coordinates (e.g. 32.0836, 72.6711)"
            className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="button"
          onClick={handleParseMapsLink}
          className="px-3 py-2 text-xs font-semibold text-slate-800 bg-amber-300 hover:bg-amber-400 rounded-lg cursor-pointer whitespace-nowrap"
        >
          Extract Pin
        </button>
      </div>

      {/* Manual Editable Lat / Lng */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Latitude</label>
          <input
            type="number"
            step="any"
            value={latitude}
            onChange={(e) => onChange({ latitude: e.target.value, longitude })}
            placeholder="e.g. 32.083600"
            className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Longitude</label>
          <input
            type="number"
            step="any"
            value={longitude}
            onChange={(e) => onChange({ latitude, longitude: e.target.value })}
            placeholder="e.g. 72.671100"
            className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {results.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {results.slice(0, 4).map((r, idx) => (
            <button
              key={`${r.lat}-${r.lng}-${idx}`}
              type="button"
              onClick={() => {
                onChange({ latitude: r.lat.toFixed(6), longitude: r.lng.toFixed(6) });
                setStatusMsg({
                  kind: 'ok',
                  text: `Selected: ${r.displayName.slice(0, 70)}`,
                });
              }}
              className="text-[11px] text-left px-2.5 py-1 bg-white border border-slate-300 hover:border-blue-600 rounded-md cursor-pointer max-w-full truncate"
            >
              {r.displayName}
            </button>
          ))}
        </div>
      )}

      {statusMsg && (
        <div
          className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg border ${
            statusMsg.kind === 'err'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Live Map Picker / Preview */}
      <div className="h-[220px] w-full rounded-lg overflow-hidden border border-slate-300 bg-white relative">
        {apiKey ? (
          <APIProvider apiKey={apiKey}>
            <GoogleMap
              defaultCenter={mapCenter}
              center={mapCenter}
              defaultZoom={hasValidPin ? 14 : 11}
              mapId="nexgen-branch-picker"
              disableDefaultUI={false}
              streetViewControl={false}
              onClick={(ev) => {
                const ll = ev.detail.latLng;
                if (!ll) return;
                onChange({
                  latitude: ll.lat.toFixed(6),
                  longitude: ll.lng.toFixed(6),
                });
                setStatusMsg({
                  kind: 'ok',
                  text: `Pin moved on map to ${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}.`,
                });
              }}
            >
              <AdvancedMarker
                position={mapCenter}
                draggable
                onDragEnd={(ev) => {
                  const ll = ev.latLng;
                  if (!ll) return;
                  onChange({
                    latitude: ll.lat().toFixed(6),
                    longitude: ll.lng().toFixed(6),
                  });
                  setStatusMsg({
                    kind: 'ok',
                    text: `Pin dragged to ${ll.lat().toFixed(6)}, ${ll.lng().toFixed(6)}.`,
                  });
                }}
              >
                <Pin background="#0F172A" borderColor="#D4A017" glyphColor="#FBBF24" />
              </AdvancedMarker>
            </GoogleMap>
          </APIProvider>
        ) : (
          <iframe
            title="Branch Location Map Preview"
            src={osmEmbedUrl}
            className="w-full h-full border-0"
            loading="lazy"
          />
        )}
      </div>
      <p className="text-[10.5px] text-slate-500">
        {apiKey
          ? 'Click anywhere on the map or drag the gold pin to fine-tune the exact office location.'
          : 'Live map preview shown via OpenStreetMap. Use Auto-Geocode, Device GPS, Google Maps link paste, or Lat/Lng inputs above to place the exact pin.'}
      </p>
    </div>
  );
};
