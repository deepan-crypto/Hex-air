import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { searchCities } from '../api/client';
import { ActionButton, StatusBanner, type ActionState } from './ui/ActionFeedback';
import type { CitySearchResult } from '../types/hexair';

const QUICK_CITIES: string[] = ['Bengaluru', 'Mumbai', 'Chennai', 'Coimbatore'];

export interface CitySelectionPayload {
  city: string;
  lat?: number;
  lon?: number;
  label?: string;
  admin1?: string | null;
  country?: string | null;
  timezone?: string;
}

interface CityLookupBoxProps {
  initialCity?: string;
  actionState?: ActionState;
  statusBanner?: { tone: 'idle' | 'running' | 'done' | 'error' | 'info'; message: string } | null;
  showReturnToDelhi?: boolean;
  compact?: boolean;
  onSelectCity: (payload: CitySelectionPayload) => void;
}

export default function CityLookupBox({
  initialCity = '',
  actionState = 'idle',
  statusBanner = null,
  showReturnToDelhi = false,
  compact = false,
  onSelectCity,
}: CityLookupBoxProps) {
  const [query, setQuery] = useState(initialCity);
  const [suggestions, setSuggestions] = useState<CitySearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [autocompleteNote, setAutocompleteNote] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchRef = useRef(false);

  useEffect(() => {
    setQuery(initialCity);
    skipNextFetchRef.current = true;
  }, [initialCity]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setAutocompleteNote(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchCities(trimmed);
        if (cancelled) return;
        setSuggestions(res);
        setActiveIndex(res.length > 0 ? 0 : -1);
        setAutocompleteNote(res.length === 0 ? 'No matching cities returned.' : null);
      } catch {
        if (cancelled) return;
        setSuggestions([]);
        setAutocompleteNote('Autocomplete unavailable (submit directly to check API).');
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const chooseSuggestion = (item: CitySearchResult) => {
    skipNextFetchRef.current = true;
    setQuery(item.name);
    setOpen(false);
    setSuggestions([]);
    onSelectCity({
      city: item.name,
      lat: item.lat,
      lon: item.lon,
      label: item.name,
      admin1: item.admin1,
      country: item.country,
      timezone: item.timezone,
    });
  };

  const submitRaw = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setOpen(false);
    onSelectCity({ city: trimmed });
  };

  return (
    <div ref={wrapperRef} className="flex flex-col gap-xs w-full">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <label htmlFor="city-lookup-input" className="font-label text-label-xs uppercase text-ink-muted">
          Check Any City (Live AQI &amp; Weather)
        </label>
        {showReturnToDelhi && (
          <Link
            to="/advisor"
            className="px-sm py-0.5 bg-surface border border-outline rounded-sm font-mono text-mono-sm text-on-surface hover:border-primary transition-colors duration-100"
          >
            Delhi NCR Grounds
          </Link>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-sm">
        <div className="relative flex-1 min-w-[220px]">
          <input
            id="city-lookup-input"
            type="text"
            role="combobox"
            aria-expanded={open && (suggestions.length > 0 || Boolean(autocompleteNote))}
            aria-autocomplete="list"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setOpen(true);
                setActiveIndex((prev) =>
                  suggestions.length > 0 ? Math.min(suggestions.length - 1, prev + 1) : -1,
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((prev) => Math.max(0, prev - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (open && activeIndex >= 0 && suggestions[activeIndex]) {
                  chooseSuggestion(suggestions[activeIndex]);
                } else {
                  submitRaw();
                }
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
            placeholder="Type any city (e.g., Bengaluru, Mumbai, Jaipur)..."
            className="w-full bg-surface border border-outline rounded-sm px-md py-xs font-mono text-mono-sm text-on-surface focus:outline-none focus:border-primary"
          />

          {open && (suggestions.length > 0 || autocompleteNote) && (
            <div
              role="listbox"
              aria-label="Matching cities"
              className="absolute left-0 right-0 top-full mt-1 z-40 bg-surface border-2 border-primary max-h-60 overflow-y-auto shadow-sm"
            >
              {suggestions.map((item, idx) => {
                const region = [item.name, item.admin1, item.country].filter(Boolean).join(', ');
                const active = idx === activeIndex;
                return (
                  <button
                    key={`${item.name}-${item.lat}-${item.lon}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => chooseSuggestion(item)}
                    className={`w-full text-left px-md py-xs border-b border-outline last:border-b-0 font-mono text-mono-sm flex items-center justify-between gap-md cursor-pointer ${
                      active ? 'bg-primary text-on-primary' : 'bg-surface text-on-surface hover:bg-surface-subtle'
                    }`}
                  >
                    <span className="truncate">{region}</span>
                    <span className={`tabular-nums shrink-0 ${active ? 'text-on-primary' : 'text-ink-muted'}`}>
                      {item.lat.toFixed(2)}, {item.lon.toFixed(2)}
                    </span>
                  </button>
                );
              })}
              {suggestions.length === 0 && autocompleteNote && (
                <div className="px-md py-xs font-mono text-mono-sm text-ink-muted">
                  {autocompleteNote}
                </div>
              )}
            </div>
          )}
        </div>

        <ActionButton
          id="btn-city-lookup"
          state={actionState}
          idleLabel="Check Live AQI"
          runningLabel="Checking live feeds…"
          doneLabel="✓ Live Data Loaded"
          errorLabel="✕ City not found"
          variant="primary"
          disabled={query.trim().length === 0}
          onClick={submitRaw}
        />
      </div>

      {/* Quick-pick city chips */}
      <div className={`flex flex-wrap items-center gap-xs ${compact ? 'pt-0.5' : 'pt-1'}`}>
        <span className="font-mono text-mono-sm text-ink-muted">Quick pick:</span>
        {QUICK_CITIES.map((cityName) => (
          <button
            key={cityName}
            type="button"
            onClick={() => {
              skipNextFetchRef.current = true;
              setQuery(cityName);
              setOpen(false);
              onSelectCity({ city: cityName });
            }}
            className="px-sm py-0.5 bg-surface border border-outline rounded-sm font-mono text-mono-sm text-on-surface hover:border-primary hover:bg-surface-subtle cursor-pointer transition-colors duration-100"
          >
            {cityName}
          </button>
        ))}
      </div>

      {statusBanner && <StatusBanner tone={statusBanner.tone} message={statusBanner.message} />}
    </div>
  );
}
