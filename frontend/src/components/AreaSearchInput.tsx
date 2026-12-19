import { useEffect, useMemo, useRef, useState } from 'react';
import type { GroundAssessment } from '../types/hexair';
import { CPCB_BAND_STYLE } from '../data/fallbackData';
import { getRoadCorridor } from '../data/roadCorridors';

interface LocalityAnchor {
  label: string;
  lat: number;
  lon: number;
}

const DELHI_LOCALITIES: LocalityAnchor[] = [
  { label: 'Connaught Place / Rajiv Chowk', lat: 28.6315, lon: 77.2167 },
  { label: 'Hauz Khas / Green Park', lat: 28.5494, lon: 77.2001 },
  { label: 'Saket / Malviya Nagar', lat: 28.5245, lon: 77.2066 },
  { label: 'Vasant Kunj / Munirka', lat: 28.5293, lon: 77.1539 },
  { label: 'Karol Bagh / Patel Nagar', lat: 28.6519, lon: 77.1909 },
  { label: 'Civil Lines / North Campus', lat: 28.6768, lon: 77.2249 },
  { label: 'Mayur Vihar / Patparganj', lat: 28.6096, lon: 77.2952 },
  { label: 'Noida Sector 18 / Film City', lat: 28.5708, lon: 77.3261 },
  { label: 'Rohini / Pitampura', lat: 28.7041, lon: 77.1025 },
  { label: 'DLF Cyber City / Gurugram', lat: 28.495, lon: 77.0895 },
  { label: 'Janakpuri / Dwarka Mor', lat: 28.6219, lon: 77.0878 },
  { label: 'Lajpat Nagar / Defence Colony', lat: 28.5677, lon: 77.2433 },
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

interface AreaSearchInputProps {
  grounds: GroundAssessment[];
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  placeholder?: string;
  showH3Meta?: boolean;
  className?: string;
}

export default function AreaSearchInput({
  grounds,
  selectedGroundId,
  onSelectGround,
  placeholder = 'Type road or area (e.g. Outer Ring Road, DND, ITO, Saket)...',
  showH3Meta = false,
  className = '',
}: AreaSearchInputProps) {
  const selectedGround = grounds.find((g) => g.ground_id === selectedGroundId) || grounds[0];
  const selectedCorridor = selectedGround ? getRoadCorridor(selectedGround.ground_id, selectedGround.name) : null;
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [matchedNotice, setMatchedNotice] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen && selectedGround && selectedCorridor) {
      setQuery(
        showH3Meta
          ? `${selectedCorridor.roadName} · Res8 ${selectedGround.h3_res8}`
          : selectedCorridor.roadName,
      );
    }
  }, [selectedGround, selectedCorridor, isOpen, showH3Meta]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const normalizedQuery = query.trim().toLowerCase();

  const matchingGrounds = useMemo(() => {
    if (!normalizedQuery || (selectedCorridor && query.startsWith(selectedCorridor.roadName) && !isOpen)) {
      return grounds;
    }
    if (selectedGround && selectedCorridor && normalizedQuery === `${selectedCorridor.roadName} · res8 ${selectedGround.h3_res8}`.toLowerCase()) {
      return grounds;
    }
    return grounds.filter((g) => {
      const road = getRoadCorridor(g.ground_id, g.name);
      return (
        road.roadName.toLowerCase().includes(normalizedQuery) ||
        road.corridorTag.toLowerCase().includes(normalizedQuery) ||
        road.stretch.toLowerCase().includes(normalizedQuery) ||
        g.ground_id.toLowerCase().includes(normalizedQuery) ||
        g.h3_res8.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [grounds, normalizedQuery, query, selectedGround, selectedCorridor, isOpen]);

  const matchingLocalities = useMemo(() => {
    if (!normalizedQuery || matchingGrounds.length === grounds.length) return [];
    return DELHI_LOCALITIES.filter((loc) => loc.label.toLowerCase().includes(normalizedQuery)).map((loc) => {
      const nearest = grounds.reduce<{ ground: GroundAssessment; dist: number } | null>((best, g) => {
        const dist = haversineKm(loc.lat, loc.lon, g.lat, g.lon);
        if (!best || dist < best.dist) return { ground: g, dist };
        return best;
      }, null);
      return {
        ...loc,
        nearestGround: nearest?.ground || grounds[0],
        distKm: nearest ? Number(nearest.dist.toFixed(1)) : 0,
      };
    });
  }, [grounds, matchingGrounds.length, normalizedQuery]);

  const selectGroundItem = (g: GroundAssessment, customNotice: string | null = null) => {
    const road = getRoadCorridor(g.ground_id, g.name);
    onSelectGround(g.ground_id);
    setMatchedNotice(customNotice);
    setIsOpen(false);
    setQuery(showH3Meta ? `${road.roadName} · Res8 ${g.h3_res8}` : road.roadName);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (matchingGrounds.length > 0) {
      selectGroundItem(matchingGrounds[0], null);
      return;
    }
    if (matchingLocalities.length > 0 && matchingLocalities[0].nearestGround) {
      const loc = matchingLocalities[0];
      const road = getRoadCorridor(loc.nearestGround.ground_id, loc.nearestGround.name);
      selectGroundItem(
        loc.nearestGround,
        `Nearest monitored corridor to "${loc.label}": ${road.roadName} (${loc.distKm} km)`,
      );
      return;
    }
    // Fallback: parse "lat, lon" if user enters coordinates directly
    const coordMatch = query.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (coordMatch && grounds.length > 0) {
      const lat = parseFloat(coordMatch[1]);
      const lon = parseFloat(coordMatch[2]);
      const nearest = grounds.reduce<{ ground: GroundAssessment; dist: number } | null>((best, g) => {
        const dist = haversineKm(lat, lon, g.lat, g.lon);
        if (!best || dist < best.dist) return { ground: g, dist };
        return best;
      }, null);
      if (nearest) {
        const road = getRoadCorridor(nearest.ground.ground_id, nearest.ground.name);
        selectGroundItem(
          nearest.ground,
          `Nearest monitored corridor to (${lat.toFixed(3)}, ${lon.toFixed(3)}): ${road.roadName} (${nearest.dist.toFixed(1)} km)`,
        );
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <form onSubmit={handleSubmit} className="relative flex items-center">
        <label htmlFor="area-search-input" className="sr-only">
          Enter or select Delhi NCR road corridor or area
        </label>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
          className="pointer-events-none absolute left-sm text-ink-muted"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          id="area-search-input"
          type="text"
          value={query}
          placeholder={placeholder}
          onFocus={() => {
            setIsOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          className="w-full bg-canvas border border-outline rounded-sm pl-xl pr-2xl py-xs font-mono text-mono-sm text-on-surface placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus:border-primary"
        />
        <button
          type="button"
          aria-label="Toggle area list"
          onClick={() => {
            if (!isOpen) setQuery('');
            setIsOpen((prev) => !prev);
          }}
          className="absolute right-0 px-sm py-xs text-ink-muted hover:text-on-surface cursor-pointer"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </form>

      {matchedNotice && (
        <p className="mt-xs font-mono text-mono-sm text-cpcb-good">
          {matchedNotice}
        </p>
      )}

      {isOpen && (
        <div
          role="listbox"
          className="absolute z-40 left-0 right-0 mt-xs max-h-64 overflow-y-auto bg-surface border border-outline shadow-lg"
        >
          {matchingGrounds.map((g) => {
            const road = getRoadCorridor(g.ground_id, g.name);
            const bandMeta =
              CPCB_BAND_STYLE[g.exposure_band || 'INSUFFICIENT_DATA'] ||
              CPCB_BAND_STYLE.INSUFFICIENT_DATA;
            const active = g.ground_id === selectedGroundId;
            return (
              <button
                key={g.ground_id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => selectGroundItem(g, null)}
                className={`w-full text-left px-md py-sm border-b border-outline last:border-b-0 flex items-center justify-between gap-sm cursor-pointer transition-colors duration-100 ${
                  active ? 'bg-surface-subtle font-semibold' : 'hover:bg-canvas'
                }`}
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-body-md text-on-surface truncate">{road.roadName}</span>
                  <span className="font-mono text-mono-sm text-ink-muted tabular-nums">
                    {road.corridorTag} · {g.h3_res8} · {g.data_source_type}
                  </span>
                </div>
                <span className={`font-mono text-mono-sm shrink-0 ${bandMeta.textClass}`}>
                  {bandMeta.label} · {g.pm25 != null ? `${Math.round(g.pm25)}` : '—'}
                </span>
              </button>
            );
          })}

          {matchingLocalities.map((loc) => {
            const nearestRoad = getRoadCorridor(loc.nearestGround.ground_id, loc.nearestGround.name);
            return (
              <button
                key={loc.label}
                type="button"
                onClick={() =>
                  selectGroundItem(
                    loc.nearestGround,
                    `Matched area "${loc.label}" → ${nearestRoad.roadName} (${loc.distKm} km)`,
                  )
                }
                className="w-full text-left px-md py-sm border-b border-outline last:border-b-0 flex items-center justify-between gap-sm hover:bg-canvas cursor-pointer"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-body-md text-on-surface truncate">
                    Area: {loc.label}
                  </span>
                  <span className="font-mono text-mono-sm text-ink-muted">
                    Nearest corridor: {nearestRoad.roadName} ({loc.distKm} km)
                  </span>
                </div>
                <span className="font-mono text-mono-sm text-cpcb-moderate shrink-0">SELECT →</span>
              </button>
            );
          })}

          {matchingGrounds.length === 0 && matchingLocalities.length === 0 && (
            <div className="px-md py-sm font-mono text-mono-sm text-ink-muted">
              No exact match. Try Outer Ring Road, DND, ITO, Mathura Road, Barapullah, Saket, or "lat, lon".
            </div>
          )}
        </div>
      )}
    </div>
  );
}
