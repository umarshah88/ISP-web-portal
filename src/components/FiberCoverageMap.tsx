import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { ArrowRight, MapPin } from 'lucide-react';
import type { Branch, CoverageArea } from '../shared/types';

interface FiberCoverageMapProps {
  branches: Branch[];
  coverageAreas: CoverageArea[];
  selectedCity?: string | null;
  selectedAreaId?: number | null;
  onRequestConnection?: (branchId: number | null, areaLabel: string, city: string) => void;
  heightClassName?: string;
  mapHeading?: string;
}

interface MapPinItem {
  id: string;
  kind: 'branch' | 'area';
  title: string;
  subtitle: string;
  statusLabel: string;
  statusTone: 'branch' | 'active' | 'expanding';
  city: string;
  branchId: number | null;
  areaName: string;
  lat: number;
  lng: number;
  details: string;
}

const CITY_CENTER_COORDS: Record<string, { lat: number; lng: number }> = {
  sargodha: { lat: 32.0836, lng: 72.6711 },
  bhagtanwala: { lat: 32.0604, lng: 72.9367 },
  silanwali: { lat: 31.8253, lng: 72.5419 },
};

const AREA_OFFSETS: Record<string, { lat: number; lng: number }> = {
  'satellite town block a-d': { lat: 32.0715, lng: 72.6902 },
  'model town bhagtanwala': { lat: 32.0642, lng: 72.9415 },
  'chak 78 nb rural fiber': { lat: 32.0445, lng: 72.9125 },
  'silanwali main bazaar & colony': { lat: 31.8268, lng: 72.5441 },
  'chak 124 sb extension': { lat: 31.8492, lng: 72.5688 },
};

function resolveCoordsForCity(city: string, idxOffset = 0): { lat: number; lng: number } {
  const normalized = city.trim().toLowerCase();
  const base = CITY_CENTER_COORDS[normalized] ?? { lat: 32.03, lng: 72.72 };
  if (idxOffset === 0) return base;
  return {
    lat: base.lat + (idxOffset % 3) * 0.008,
    lng: base.lng + ((idxOffset + 1) % 3) * 0.009,
  };
}

function resolveCoordsForArea(area: CoverageArea, idx: number): { lat: number; lng: number } {
  const byName = AREA_OFFSETS[area.areaName.trim().toLowerCase()];
  if (byName) return byName;
  return resolveCoordsForCity(area.city, idx + 1);
}

const MapViewportSync: React.FC<{
  targetLat: number;
  targetLng: number;
  targetZoom: number;
}> = ({ targetLat, targetLng, targetZoom }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    map.panTo({ lat: targetLat, lng: targetLng });
    map.setZoom(targetZoom);
  }, [map, targetLat, targetLng, targetZoom]);

  return null;
};

const PinWithInfoWindow: React.FC<{
  item: MapPinItem;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onClose: () => void;
  onRequestConnection?: (branchId: number | null, areaLabel: string, city: string) => void;
}> = ({ item, isSelected, onSelect, onClose, onRequestConnection }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  const pinPalette =
    item.statusTone === 'branch'
      ? { background: '#0F172A', borderColor: '#D4A017', glyphColor: '#FBBF24' }
      : item.statusTone === 'active'
        ? { background: '#059669', borderColor: '#064E3B', glyphColor: '#FFFFFF' }
        : { background: '#D97706', borderColor: '#78350F', glyphColor: '#FFFFFF' };

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: item.lat, lng: item.lng }}
        title={item.title}
        onClick={() => onSelect(item.id)}
      >
        <Pin
          background={pinPalette.background}
          borderColor={pinPalette.borderColor}
          glyphColor={pinPalette.glyphColor}
          scale={item.kind === 'branch' ? 1.15 : 1}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={270} onCloseClick={onClose}>
          <div className="p-1 text-slate-900 space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-700">
              {item.statusLabel}
            </div>
            <div className="font-display text-sm font-bold text-slate-950">{item.title}</div>
            <div className="text-xs text-slate-600">{item.subtitle}</div>
            <div className="text-xs text-slate-500">{item.details}</div>
            {onRequestConnection && (
              <button
                type="button"
                onClick={() => onRequestConnection(item.branchId, item.areaName, item.city)}
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-800 cursor-pointer"
              >
                Apply for Fiber <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const MapLoadingGuard: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const status = useApiLoadingStatus();

  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-100 text-slate-700">
        <MapPin className="w-7 h-7 text-amber-600 mb-2" />
        <p className="text-sm font-semibold">Unable to load interactive Google Map.</p>
        <p className="text-xs text-slate-500 mt-1">
          Verify your network connection or Google Maps API key configuration.
        </p>
      </div>
    );
  }

  return <>{children}</>;
};

export const FiberCoverageMap: React.FC<FiberCoverageMapProps> = ({
  branches,
  coverageAreas,
  selectedCity,
  selectedAreaId,
  onRequestConnection,
  heightClassName = 'h-[360px] sm:h-[420px]',
  mapHeading,
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  const pins = useMemo<MapPinItem[]>(() => {
    const branchPins: MapPinItem[] = branches.map((b, idx) => {
      const coords =
        typeof b.latitude === 'number' && typeof b.longitude === 'number'
          ? { lat: b.latitude, lng: b.longitude }
          : resolveCoordsForCity(b.city, idx);
      return {
        id: `branch-${b.id}`,
        kind: 'branch',
        title: b.name,
        subtitle: `${b.city} · Branch Code ${b.code}`,
        statusLabel: 'Regional Branch Office',
        statusTone: 'branch',
        city: b.city,
        branchId: b.id,
        areaName: b.address,
        lat: coords.lat,
        lng: coords.lng,
        details: `${b.address} · ${b.phone}`,
      };
    });

    const areaPins: MapPinItem[] = coverageAreas.map((area, idx) => {
      const coords =
        typeof area.latitude === 'number' && typeof area.longitude === 'number'
          ? { lat: area.latitude, lng: area.longitude }
          : resolveCoordsForArea(area, idx);
      const isLive = area.status === 'active';
      return {
        id: `area-${area.id}`,
        kind: 'area',
        title: area.areaName,
        subtitle: `${area.city} Optical Zone`,
        statusLabel: isLive
          ? 'FTTH Active Sector'
          : area.status === 'under_construction'
            ? 'Fiber Splicing Now'
            : 'Planned Rollout',
        statusTone: isLive ? 'active' : 'expanding',
        city: area.city,
        branchId: area.branchId,
        areaName: area.areaName,
        lat: coords.lat,
        lng: coords.lng,
        details: isLive
          ? `${area.householdsCovered.toLocaleString()} fiber-ready premises`
          : `Estimated completion: ${area.estimatedCompletion ?? '2027'}`,
      };
    });

    return [...branchPins, ...areaPins];
  }, [branches, coverageAreas]);

  const viewportTarget = useMemo(() => {
    if (selectedAreaId) {
      const areaPin = pins.find((p) => p.id === `area-${selectedAreaId}`);
      if (areaPin) {
        return { lat: areaPin.lat, lng: areaPin.lng, zoom: 14 };
      }
    }
    if (selectedCity) {
      const coords = resolveCoordsForCity(selectedCity);
      return { lat: coords.lat, lng: coords.lng, zoom: 12 };
    }
    return { lat: 31.98, lng: 72.73, zoom: 10 };
  }, [selectedAreaId, selectedCity, pins]);

  const handleSelectPin = useCallback((id: string) => {
    setSelectedPinId(id);
  }, []);

  const handleClosePin = useCallback(() => {
    setSelectedPinId(null);
  }, []);

  const uniqueCitiesCount = useMemo(
    () => new Set(branches.map((b) => b.city.trim()).filter(Boolean)).size,
    [branches]
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">
          {mapHeading ||
            `Interactive Multi-City Fiber Coverage Map (${branches.length} Branches · ${uniqueCitiesCount} Cities)`}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-900 border border-amber-500 inline-block" />
            Branch PoP
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
            Active FTTH
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
            Expansion Zone
          </span>
        </div>
      </div>

      <div
        className={`w-full ${heightClassName} rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 relative shadow-xs`}
      >
        {!apiKey ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-slate-600">
            <MapPin className="w-7 h-7 text-amber-600 mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              Google Maps API Key Not Loaded
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Restart the server after provisioning VITE_GOOGLE_MAPS_API_KEY to activate live map
              tiles.
            </p>
          </div>
        ) : (
          <APIProvider apiKey={apiKey} language="en" region="PK" libraries={['marker']}>
            <MapLoadingGuard>
              <GoogleMap
                defaultCenter={{ lat: 31.98, lng: 72.73 }}
                defaultZoom={10}
                mapId="DEMO_MAP_ID"
                gestureHandling="cooperative"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
              >
                <MapViewportSync
                  targetLat={viewportTarget.lat}
                  targetLng={viewportTarget.lng}
                  targetZoom={viewportTarget.zoom}
                />
                {pins.map((item) => (
                  <PinWithInfoWindow
                    key={item.id}
                    item={item}
                    isSelected={selectedPinId === item.id}
                    onSelect={handleSelectPin}
                    onClose={handleClosePin}
                    onRequestConnection={onRequestConnection}
                  />
                ))}
              </GoogleMap>
            </MapLoadingGuard>
          </APIProvider>
        )}
      </div>
    </div>
  );
};
