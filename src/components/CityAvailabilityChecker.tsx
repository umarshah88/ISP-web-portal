import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  MapPin,
  Search,
  Sparkles,
} from 'lucide-react';
import { filterCityAreas, groupCoverageByCity } from '../shared/publicRoutes';
import type { Branch, CoverageArea } from '../shared/types';
import { FiberCoverageMap } from './FiberCoverageMap';

interface CityAvailabilityCheckerProps {
  branches: Branch[];
  coverageAreas: CoverageArea[];
  onRequestConnection: (branchId: number | null, areaLabel: string, city: string) => void;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  mapHeading?: string;
}

const CityLandmarkSvg: React.FC<{ city: string; active: boolean }> = ({ city, active }) => {
  const strokeMain = active ? '#0F172A' : '#94A3B8';
  const accentFill = active ? '#BAE6FD' : '#F1F5F9';
  const goldAccent = active ? '#D4A017' : '#CBD5E1';
  const key = city.trim().toLowerCase();

  if (key.includes('sargodha')) {
    // Architectural swept monument landmark (PAF / Eagle Gate silhouette inspired)
    return (
      <svg viewBox="0 0 80 80" className="w-14 h-14" fill="none" aria-hidden="true">
        <circle cx="40" cy="40" r="36" fill={accentFill} />
        <path
          d="M14 58 H66 M20 53 H60"
          stroke={strokeMain}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M34 53 C34 38 42 22 54 14 C48 27 45 39 45 53 Z"
          fill={goldAccent}
          stroke={strokeMain}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M27 53 C28 42 33 31 41 24 C38 35 37 44 37 53"
          stroke={strokeMain}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (key.includes('bhagtanwala')) {
    // Heritage clock & arched gate pavilion
    return (
      <svg viewBox="0 0 80 80" className="w-14 h-14" fill="none" aria-hidden="true">
        <circle cx="40" cy="40" r="36" fill={accentFill} />
        <path d="M16 58 H64" stroke={strokeMain} strokeWidth="2" strokeLinecap="round" />
        <rect
          x="29"
          y="25"
          width="22"
          height="33"
          rx="2"
          fill="#FFFFFF"
          stroke={strokeMain}
          strokeWidth="1.8"
        />
        <path
          d="M26 25 L40 15 L54 25 Z"
          fill={goldAccent}
          stroke={strokeMain}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <circle cx="40" cy="34" r="4.5" stroke={strokeMain} strokeWidth="1.6" />
        <path d="M35 58 V46 C35 43.5 37.2 41.5 40 41.5 C42.8 41.5 45 43.5 45 46 V58" stroke={strokeMain} strokeWidth="1.8" />
      </svg>
    );
  }

  if (key.includes('silanwali')) {
    // Canal truss bridge & twin towers landmark
    return (
      <svg viewBox="0 0 80 80" className="w-14 h-14" fill="none" aria-hidden="true">
        <circle cx="40" cy="40" r="36" fill={accentFill} />
        <path d="M14 54 H66" stroke={strokeMain} strokeWidth="2" strokeLinecap="round" />
        <path d="M18 54 L26 34 H54 L62 54" stroke={strokeMain} strokeWidth="1.8" strokeLinejoin="round" />
        <path
          d="M26 34 L34 54 M34 54 L40 34 M40 34 L46 54 M46 54 L54 34"
          stroke={goldAccent}
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path d="M22 60 Q31 57 40 60 Q49 63 58 60" stroke={strokeMain} strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  // Fallback regional skyline landmark
  return (
    <svg viewBox="0 0 80 80" className="w-14 h-14" fill="none" aria-hidden="true">
      <circle cx="40" cy="40" r="36" fill={accentFill} />
      <path d="M15 58 H65" stroke={strokeMain} strokeWidth="2" strokeLinecap="round" />
      <rect x="22" y="34" width="14" height="24" fill="#FFFFFF" stroke={strokeMain} strokeWidth="1.8" />
      <rect x="36" y="22" width="20" height="36" fill={goldAccent} stroke={strokeMain} strokeWidth="1.8" />
      <path d="M41 30 H51 M41 37 H51 M41 44 H51" stroke={strokeMain} strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
};

export const CityAvailabilityChecker: React.FC<CityAvailabilityCheckerProps> = ({
  branches,
  coverageAreas,
  onRequestConnection,
  eyebrow = 'Optical Coverage Verification',
  title = 'Select city to check your area',
  subtitle = 'Step 1: Choose your city to unlock active optical fiber sectors, live capacity, and expansion timelines.',
  mapHeading,
}) => {
  const cities = useMemo(
    () => groupCoverageByCity(coverageAreas, branches),
    [coverageAreas, branches]
  );

  const [selectedCity, setSelectedCity] = useState<string | null>(null);
  const [selectedAreaId, setSelectedAreaId] = useState<number | null>(null);
  const [areaSearch, setAreaSearch] = useState('');

  const activeCitySummary = useMemo(
    () => cities.find((c) => c.city === selectedCity) ?? null,
    [cities, selectedCity]
  );

  const filteredAreas = useMemo(() => {
    if (!activeCitySummary) return [];
    return filterCityAreas(activeCitySummary.areas, areaSearch);
  }, [activeCitySummary, areaSearch]);

  const selectedArea = useMemo(
    () => activeCitySummary?.areas.find((a) => a.id === selectedAreaId) ?? null,
    [activeCitySummary, selectedAreaId]
  );

  const handleCitySelect = (cityName: string) => {
    setSelectedCity(cityName);
    setSelectedAreaId(null);
    setAreaSearch('');
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 shadow-sm">
      <div className="text-center max-w-2xl mx-auto">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-700 mb-2">
          {eyebrow}
        </p>
        <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900">
          {title}
        </h2>
        <p className="mt-2.5 text-sm text-slate-600">{subtitle}</p>
      </div>

      {/* Step 1: Circular City Landmark Selector */}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-6 sm:gap-10">
        {cities.map((cityObj) => {
          const isSelected = selectedCity === cityObj.city;
          return (
            <button
              key={cityObj.city}
              type="button"
              onClick={() => handleCitySelect(cityObj.city)}
              aria-pressed={isSelected}
              className="group flex flex-col items-center gap-2.5 focus:outline-none cursor-pointer"
            >
              <div
                className={`w-24 h-24 rounded-full flex items-center justify-center transition-all ${
                  isSelected
                    ? 'border-2 border-slate-900 bg-sky-50 ring-4 ring-amber-400/25 shadow-sm'
                    : 'border border-slate-300 bg-white group-hover:border-slate-500 group-hover:bg-slate-50'
                }`}
              >
                <CityLandmarkSvg city={cityObj.city} active={isSelected} />
              </div>
              <span
                className={`text-sm font-medium transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'text-slate-950 font-semibold'
                    : 'text-slate-600 group-hover:text-slate-900'
                }`}
              >
                {cityObj.city}
              </span>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                {cityObj.activeAreaCount} Live · {cityObj.areas.length} Sectors
              </span>
            </button>
          );
        })}
      </div>

      {/* Step 2: Select Area in Chosen City */}
      {!activeCitySummary ? (
        <div className="mt-8 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-5 py-4 text-center text-sm text-slate-500">
          Select a city emblem above to view serviced blocks, housing societies, and deployment zones.
        </div>
      ) : (
        <div className="mt-8 pt-7 border-t border-slate-200 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Step 2 · {activeCitySummary.branchName}
              </div>
              <h3 className="font-display text-lg font-semibold text-slate-900 mt-0.5">
                Select your area in {activeCitySummary.city}
              </h3>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={areaSearch}
                onChange={(e) => setAreaSearch(e.target.value)}
                aria-label={`Search areas in ${activeCitySummary.city}`}
                placeholder={`Filter areas in ${activeCitySummary.city}...`}
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          {filteredAreas.length === 0 ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-sm text-slate-600">
                Your street in {activeCitySummary.city} is not listed yet. Submit an address
                survey request so our {activeCitySummary.branchName} fiber team can check FAT port
                capacity.
              </p>
              <button
                type="button"
                onClick={() =>
                  onRequestConnection(
                    activeCitySummary.branchId,
                    areaSearch || `${activeCitySummary.city} Survey`,
                    activeCitySummary.city
                  )
                }
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Request Street Survey
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredAreas.map((area) => {
                const isActiveArea = selectedAreaId === area.id;
                const isLive = area.status === 'active';
                return (
                  <button
                    key={area.id}
                    type="button"
                    onClick={() => setSelectedAreaId(area.id)}
                    className={`text-left p-4 rounded-xl border transition-all flex items-start justify-between gap-3 cursor-pointer ${
                      isActiveArea
                        ? 'border-slate-900 bg-sky-50/70 ring-2 ring-amber-400/30'
                        : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                        <span className="font-display text-sm font-semibold text-slate-900 truncate">
                          {area.areaName}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-600 font-mono tabular-nums">
                        {isLive
                          ? `${area.householdsCovered.toLocaleString()} fiber-ready premises · GPON OLT Active`
                          : `Deployment target: ${area.estimatedCompletion ?? 'Q1 2027'}`}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 ${
                        isLive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {isLive ? 'FTTH Active' : area.status === 'under_construction' ? 'Splicing Now' : 'Planned'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {selectedArea && (
            <div className="rounded-xl bg-slate-900 text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                {selectedArea.status === 'active' ? (
                  <CheckCircle2 className="w-5 h-5 text-amber-400 mt-0.5 shrink-0" />
                ) : (
                  <Clock className="w-5 h-5 text-amber-400 mt-0.5 shrink-0" />
                )}
                <div>
                  <div className="text-sm font-semibold">
                    {selectedArea.status === 'active'
                      ? `Fiber ready in ${selectedArea.areaName}, ${selectedArea.city}`
                      : `Pre-booking open for ${selectedArea.areaName}, ${selectedArea.city}`}
                  </div>
                  <p className="text-xs text-slate-300 mt-1">
                    {selectedArea.status === 'active'
                      ? `Same-day drop splicing available via ${activeCitySummary.branchName} with GPON dual-band ONT.`
                      : `Estimated commercial go-live ${selectedArea.estimatedCompletion ?? '2027'}. Reserve priority port allocation today.`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onRequestConnection(
                    selectedArea.branchId,
                    selectedArea.areaName,
                    selectedArea.city
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Apply for {selectedArea.city} Fiber
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Interactive Google Maps Regional Fiber Locator */}
      <div className="mt-8 pt-7 border-t border-slate-200">
        <FiberCoverageMap
          branches={branches}
          coverageAreas={coverageAreas}
          selectedCity={selectedCity}
          selectedAreaId={selectedAreaId}
          onRequestConnection={onRequestConnection}
          mapHeading={mapHeading}
        />
      </div>
    </div>
  );
};
