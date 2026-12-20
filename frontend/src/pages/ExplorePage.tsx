import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import CityLookupBox, { type CitySelectionPayload } from '../components/CityLookupBox';
import {
  ActionButton,
  IndeterminateBar,
  StatusBanner,
  type ActionState,
  type ToastNotice,
} from '../components/ui/ActionFeedback';
import { fetchExploreCity } from '../api/client';
import { CPCB_BAND_STYLE, CONFIDENCE_BADGE_GLYPH } from '../data/fallbackData';
import { getPersonaUiMeta, mapRoadCodeLabel } from '../data/roadCorridors';
import { getCityCorridorLabel } from '../utils/cityExploreFallback';
import { ROAD_READINESS_HONESTY_NOTE, evaluateRoadReadiness } from '../utils/roadReadiness';
import type { ExploreResponse, Persona } from '../types/hexair';

interface ExplorePageProps {
  persona: Persona;
  onNotify?: (notice: ToastNotice) => void;
}

interface ChartDatum {
  hourLabel: string;
  pm25: number;
  band: string;
  metricBasis: string;
  fill: string;
  isBest: boolean;
}

export default function ExplorePage({ persona, onNotify }: ExplorePageProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [lookupState, setLookupState] = useState<ActionState>('idle');
  const [statusBanner, setStatusBanner] = useState<{
    tone: 'idle' | 'running' | 'done' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [data, setData] = useState<ExploreResponse | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);

  const cityParam = searchParams.get('city') || '';
  const latParam = searchParams.get('lat');
  const lonParam = searchParams.get('lon');
  const labelParam = searchParams.get('label') || '';
  const admin1Param = searchParams.get('admin1');
  const countryParam = searchParams.get('country');
  const tzParam = searchParams.get('timezone') || undefined;

  const activeCityQuery = cityParam || labelParam || (latParam ? '' : 'Bengaluru');

  const runLookup = useCallback(async () => {
    setLookupState('running');
    setErrorCode(null);
    setErrorDetail(null);
    setStatusBanner({
      tone: 'running',
      message: `Checking live OpenAQ v3 + Open-Meteo CAMS feeds for ${activeCityQuery || `${latParam}, ${lonParam}`}…`,
    });

    try {
      const latNum = latParam !== null ? Number(latParam) : undefined;
      const lonNum = lonParam !== null ? Number(lonParam) : undefined;
      const res = await fetchExploreCity({
        city: activeCityQuery || undefined,
        lat: Number.isFinite(latNum) ? latNum : undefined,
        lon: Number.isFinite(lonNum) ? lonNum : undefined,
        label: labelParam || activeCityQuery || undefined,
        admin1: admin1Param,
        country: countryParam,
        timezone: tzParam,
        persona,
      });
      setData(res);
      setLookupState('done');
      const now = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const stCount = res.stations?.length ?? 0;
      const sourceNote =
        stCount > 0
          ? `${stCount} station${stCount === 1 ? '' : 's'} found · Open-Meteo CAMS ~45 km`
          : 'CAMS fallback only';
      const msg = `✓ DONE · CITY_POINT_LOOKUP · ${sourceNote} · updated ${now}`;
      setStatusBanner({ tone: 'done', message: msg });
      onNotify?.({ id: `explore-${Date.now()}`, tone: 'done', message: msg });
      window.setTimeout(() => setLookupState('idle'), 2500);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to reach live lookup API';
      const isNotFound = rawMsg.includes('HTTP 404') || rawMsg.toLowerCase().includes('not found');
      const code = isNotFound ? 'CITY_NOT_FOUND' : 'API_OFFLINE_ERROR';
      setErrorCode(code);
      setErrorDetail(rawMsg);
      setData(null);
      setLookupState('error');
      const msg = isNotFound
        ? `✕ City not found (${activeCityQuery}) — verify spelling or select a suggestion.`
        : `✕ ${code}: ${rawMsg}`;
      setStatusBanner({ tone: 'error', message: msg });
      onNotify?.({ id: `explore-err-${Date.now()}`, tone: 'error', message: msg });
    }
  }, [activeCityQuery, latParam, lonParam, labelParam, admin1Param, countryParam, tzParam, persona, onNotify]);

  useEffect(() => {
    void runLookup();
  }, [runLookup]);

  const handleSelectCity = (payload: CitySelectionPayload) => {
    const next = new URLSearchParams();
    next.set('city', payload.city);
    if (payload.lat !== undefined && payload.lon !== undefined) {
      next.set('lat', String(payload.lat));
      next.set('lon', String(payload.lon));
    }
    if (payload.label) next.set('label', payload.label);
    if (payload.admin1) next.set('admin1', payload.admin1);
    if (payload.country) next.set('country', payload.country);
    if (payload.timezone) next.set('timezone', payload.timezone);
    setSearchParams(next);
  };

  const chartData: ChartDatum[] = useMemo(() => {
    if (!data?.windows?.length) return [];
    const bestTs = data.best_window?.hour_ts;
    return data.windows.slice(0, 24).map((slot) => {
      const band = slot.exposure_band || 'INSUFFICIENT_DATA';
      const meta = CPCB_BAND_STYLE[band] || CPCB_BAND_STYLE.INSUFFICIENT_DATA;
      return {
        hourLabel: slot.hour_ts?.slice(11, 16) || '',
        pm25: Math.round(slot.pm25 ?? 0),
        band,
        metricBasis: slot.metric_basis,
        fill: meta.hex,
        isBest: Boolean(bestTs && slot.hour_ts === bestTs),
      };
    });
  }, [data]);

  const bestChartLabel = useMemo(() => {
    const best = chartData.find((d) => d.isBest);
    return best ? best.hourLabel : undefined;
  }, [chartData]);

  const bandMeta =
    CPCB_BAND_STYLE[data?.summary.exposure_band || 'INSUFFICIENT_DATA'] ||
    CPCB_BAND_STYLE.INSUFFICIENT_DATA;
  const confGlyph =
    CONFIDENCE_BADGE_GLYPH[data?.summary.confidence_tier || 'INSUFFICIENT_DATA'] ||
    CONFIDENCE_BADGE_GLYPH.INSUFFICIENT_DATA;

  const locationTitle = data
    ? [data.location.name, data.location.admin1, data.location.country].filter(Boolean).join(', ')
    : activeCityQuery || 'Explore City';

  const combinedFlags = useMemo(() => {
    if (!data) return [];
    const raw =
      persona === 'cricket'
        ? data.personas.cricket.flags
        : data.personas.elder.flags;
    return raw || [];
  }, [data, persona]);

  const readiness = data
    ? evaluateRoadReadiness({
        exposureBand: data.summary.exposure_band,
        visibility: data.weather.visibility,
        relativeHumidity: data.weather.relative_humidity_2m,
        weatherCode: data.weather.weather_code,
        flags: combinedFlags,
      })
    : null;

  const allFlags = useMemo(() => {
    if (!readiness) return combinedFlags;
    return Array.from(new Set([...combinedFlags, ...readiness.fog.fogFlags]));
  }, [combinedFlags, readiness]);

  return (
    <div className="flex-1 flex flex-col">
      <IndeterminateBar active={lookupState === 'running'} />

      {/* Top Search Workspace Bar */}
      <section
        aria-label="Check any city search bar"
        className="bg-surface border-b border-outline px-xl py-md flex flex-col gap-md"
      >
        <div className="flex flex-wrap items-start justify-between gap-md">
          <div className="flex-1 min-w-[280px] max-w-3xl">
            <CityLookupBox
              initialCity={activeCityQuery}
              actionState={lookupState}
              statusBanner={statusBanner}
              showReturnToDelhi
              onSelectCity={handleSelectCity}
            />
          </div>
          <div className="flex flex-col items-start lg:items-end gap-xs pt-xs">
            <span className="font-mono text-mono-sm bg-canvas border border-outline px-sm py-xs text-on-surface">
              {data ? `${data.lookup_mode} · ${data.amenities_status}` : 'CITY_POINT_LOOKUP · NO_CURATED_AMENITIES'}
            </span>
            {data && (
              <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
                {data.location.lat.toFixed(4)}° N, {data.location.lon.toFixed(4)}° E · Res8 {data.location.h3_res8}
              </span>
            )}
          </div>
        </div>

        {/* Explicit Banner Stamp */}
        <StatusBanner
          tone="info"
          message="CITY_POINT_LOOKUP · NO_CURATED_AMENITIES — Live air quality, weather & IMD visibility readiness for any city; corridor pullover, shoulder & Pareto road ranking apply to the 12 Delhi NCR corridors."
        />
      </section>

      {/* API_OFFLINE_ERROR / City Not Found State (Never fabricate live readings) */}
      {errorCode && !data && (
        <main className="flex-1 p-2xl bg-canvas flex flex-col items-center justify-center">
          <div className="max-w-xl w-full bg-[#F9EDEE] border-2 border-[#8E2F3B] p-xl flex flex-col gap-md">
            <div className="flex items-center justify-between gap-sm border-b border-[#8E2F3B]/30 pb-sm">
              <span className="font-mono text-mono-md font-semibold text-[#6B1F29]">
                ✕ {errorCode}
              </span>
              <span className="font-mono text-mono-sm text-[#6B1F29]">NO FABRICATED DATA</span>
            </div>
            <p className="font-body text-body-md text-[#6B1F29]">
              {errorCode === 'CITY_NOT_FOUND'
                ? `No geocoding match was found for "${activeCityQuery}". Choose an autocomplete suggestion or try another city name.`
                : 'Live API is unreachable or VITE_API_BASE_URL is not configured. hex-air-lane will not fabricate live air-quality readings for arbitrary cities.'}
            </p>
            {errorDetail && (
              <pre className="font-mono text-mono-sm bg-surface border border-[#8E2F3B]/40 p-sm text-[#6B1F29] whitespace-pre-wrap">
                {errorDetail}
              </pre>
            )}
            <div className="flex flex-wrap items-center gap-md pt-xs">
              <ActionButton
                id="btn-explore-retry"
                state={lookupState}
                idleLabel="Retry Live Lookup"
                runningLabel="Checking live feeds…"
                doneLabel="✓ Live Data Loaded"
                errorLabel="✕ Retry Failed"
                variant="primary"
                onClick={() => void runLookup()}
              />
              <Link
                to="/advisor"
                className="px-md py-xs bg-surface border border-outline rounded-sm font-label text-label-xs text-on-surface hover:border-primary"
              >
                ← Back to Delhi NCR Roads
              </Link>
            </div>
          </div>
        </main>
      )}

      {/* Initial Loading Placeholder */}
      {!data && !errorCode && (
        <main className="flex-1 p-2xl bg-canvas font-mono text-mono-sm text-ink-muted">
          Fetching live OpenAQ v3 stations and Open-Meteo CAMS forecasts for {locationTitle}...
        </main>
      )}

      {/* Main Live Data Layout */}
      {data && (
        <main className="flex-1 flex flex-col bg-surface">
          {/* City & Road Header Strip */}
          <div className="px-xl py-md bg-canvas border-b border-outline flex flex-wrap items-center justify-between gap-md">
            <div className="flex flex-wrap items-baseline gap-md">
              <h1 className="font-headline text-headline-md text-on-surface">
                {locationTitle} · {getCityCorridorLabel(data.location.name)}
              </h1>
              <span className="font-mono text-mono-sm text-ink-muted tabular-nums">
                TZ: {data.location.timezone} · Res4: {data.location.h3_res4_parent} ({data.location.res4_role})
              </span>
            </div>
            <span className="font-mono text-mono-sm text-on-surface bg-surface border border-outline px-sm py-xs">
              OpenAQ: {data.summary.openaq_status} · Source: {data.summary.data_source_type} ({data.summary.source_resolution_km} km)
            </span>
          </div>

          {/* Combined Road Readiness Banner + Decoupled 3-Block Verdict Row */}
          {readiness && (
            <div className={`px-xl py-lg border-b border-outline flex flex-wrap items-center justify-between gap-md ${readiness.bannerClasses}`}>
              <div className="flex flex-col gap-xs">
                <div className="flex flex-wrap items-center gap-sm">
                  <span className="px-sm py-0.5 bg-primary text-on-primary font-mono text-mono-sm font-semibold">
                    {readiness.shortBadge}
                  </span>
                  <span className="font-headline text-headline-md text-on-surface">
                    {readiness.label} — {getCityCorridorLabel(data.location.name)}
                  </span>
                </div>
                <p className="font-body text-body-md text-on-surface">{readiness.summary}</p>
                <p className="font-mono text-[11px] text-ink-muted">{ROAD_READINESS_HONESTY_NOTE}</p>
              </div>
              <span className="font-mono text-mono-sm bg-surface border border-outline px-sm py-xs text-on-surface shrink-0">
                {getPersonaUiMeta(persona).label}
              </span>
            </div>
          )}

          <section
            aria-label="Pollution band, IMD fog tier, and decoupled data confidence"
            className="grid grid-cols-1 md:grid-cols-12 border-b border-outline"
          >
            <div className="md:col-span-4 p-xl md:border-r md:border-outline flex flex-col justify-between gap-sm bg-surface">
              <span className="font-label text-label-xs uppercase text-ink-muted">
                POLLUTION (CPCB AQI)
              </span>
              <div className="flex items-stretch gap-md">
                <div className={`w-1.5 ${bandMeta.barClass} shrink-0`} aria-hidden="true" />
                <div className="flex flex-col gap-xs">
                  <span className="font-headline text-headline-md text-on-surface">{bandMeta.label}</span>
                  <span className={`font-mono text-mono-sm tabular-nums ${bandMeta.textClass}`}>
                    {persona === 'cricket' ? data.personas.cricket.verdict : data.personas.elder.verdict}
                  </span>
                </div>
              </div>
              <p className="font-body text-body-md text-ink-muted">
                Evaluated with CPCB continuous breakpoints ({data.summary.metric_basis}).
              </p>
            </div>

            <div className="md:col-span-4 p-xl md:border-r md:border-outline flex flex-col justify-between gap-sm bg-surface">
              <span className="font-label text-label-xs uppercase text-ink-muted">
                FOG (IMD VISIBILITY)
              </span>
              {readiness && (
                <>
                  <div className="flex items-stretch gap-md">
                    <div className={`w-1.5 ${readiness.fog.barClass} shrink-0`} aria-hidden="true" />
                    <div className="flex flex-col gap-xs">
                      <span className="font-headline text-headline-md text-on-surface">
                        {readiness.fog.label}
                      </span>
                      <span className={`font-mono text-mono-sm tabular-nums ${readiness.fog.textClass}`}>
                        Visibility:{' '}
                        {readiness.fog.visibilityM !== null ? `${readiness.fog.visibilityM} m` : 'UNKNOWN'}
                      </span>
                    </div>
                  </div>
                  <p className="font-mono text-mono-sm text-ink-muted">
                    {readiness.fog.fogFlags.length > 0
                      ? readiness.fog.fogFlags.join(' · ')
                      : 'IMD fog visibility evaluated separately from AQI.'}
                  </p>
                </>
              )}
            </div>

            <div className="md:col-span-4 p-xl flex flex-col justify-between gap-sm bg-canvas">
              <span className="font-label text-label-xs uppercase text-ink-muted">
                DATA CONFIDENCE (INDEPENDENT)
              </span>
              <div>
                <span
                  role="status"
                  className="inline-flex items-center px-sm py-xs bg-primary text-on-primary rounded-none font-mono text-mono-sm tabular-nums"
                >
                  {confGlyph}
                </span>
              </div>
              <p className="font-mono text-mono-sm tabular-nums text-ink-muted leading-relaxed">
                {data.summary.confidence_reason}
              </p>
            </div>
          </section>

          {/* Quiet Metric Strip */}
          <div className="border-b border-outline bg-canvas px-xl py-sm flex flex-wrap items-center gap-x-lg gap-y-xs font-mono text-mono-sm tabular-nums">
            <span className="text-on-surface">METRIC BASIS: {data.summary.metric_basis}</span>
            <span className="text-outline" aria-hidden="true">|</span>
            <span className="text-on-surface">
              PM2.5: {data.summary.pm25 != null ? `${data.summary.pm25.toFixed(1)} µg/m³` : 'N/A'}
            </span>
            <span className="text-outline" aria-hidden="true">|</span>
            <span className="text-on-surface">
              WHO 24H RATIO: {data.summary.who_pm25_ratio != null ? `${data.summary.who_pm25_ratio}×` : 'N/A'} (15 µg/m³ guideline)
            </span>
          </div>

          {/* Side-by-Side Travel Mode Strip + Explicit Modifier Flags */}
          <section aria-label="Walk / 2-Wheeler and Car / Highway travel mode verdicts" className="border-b border-outline">
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-outline bg-surface">
              <div className={`p-lg flex flex-col gap-xs ${persona === 'elder' ? 'bg-canvas border-l-4 border-l-primary' : ''}`}>
                <div className="flex items-center justify-between gap-sm">
                  <span className="font-label text-label-xs uppercase text-ink-muted">WALK / 2-WHEELER VERDICT</span>
                  {persona === 'elder' && (
                    <span className="font-mono text-[10px] bg-primary text-on-primary px-xs">● ACTIVE</span>
                  )}
                </div>
                <span className="font-title text-title-sm text-on-surface">{data.personas.elder.verdict}</span>
                <span className="font-mono text-mono-sm text-ink-muted">Target hour assessment (short trips ≤ 3 km)</span>
              </div>

              <div className={`p-lg flex flex-col gap-xs ${persona === 'cricket' ? 'bg-canvas border-l-4 border-l-primary' : ''}`}>
                <div className="flex items-center justify-between gap-sm">
                  <span className="font-label text-label-xs uppercase text-ink-muted">CAR / HIGHWAY (2H PEAK)</span>
                  {persona === 'cricket' && (
                    <span className="font-mono text-[10px] bg-primary text-on-primary px-xs">● ACTIVE</span>
                  )}
                </div>
                <span className="font-title text-title-sm text-on-surface">{data.personas.cricket.verdict}</span>
                <span className="font-mono text-mono-sm text-ink-muted">
                  2h peak band: {data.personas.cricket.peak_band_2h || 'INSUFFICIENT_DATA'}
                </span>
              </div>
            </div>

            <div className="border-t border-outline px-xl py-md flex flex-wrap items-center gap-sm bg-surface">
              {allFlags.map((rawFlag) => {
                const mapped = mapRoadCodeLabel(rawFlag);
                return (
                  <span
                    key={rawFlag}
                    title={mapped.label !== mapped.rawCode ? `Backend flag: ${mapped.rawCode}` : undefined}
                    className="inline-flex items-center px-sm py-xs bg-canvas text-on-surface border border-outline font-mono text-mono-sm tabular-nums"
                  >
                    {mapped.label}
                  </span>
                );
              })}
            </div>
          </section>

          {/* 2-Column Hairline Grid: Pollutants + Weather | Nearest OpenAQ Stations */}
          <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-outline">
            {/* Left: Pollutants & Live Weather */}
            <div className="lg:col-span-6 lg:border-r border-outline p-xl flex flex-col gap-lg bg-surface">
              <div className="flex flex-col gap-sm">
                <h2 className="font-title text-title-sm text-on-surface">
                  Pollutants &amp; CPCB Canonical Units
                </h2>
                <div className="border border-outline overflow-x-auto">
                  <table className="w-full border-collapse text-left font-mono text-mono-sm tabular-nums">
                    <thead>
                      <tr className="border-b border-outline bg-canvas text-ink-muted">
                        <th scope="col" className="py-xs px-md">Pollutant</th>
                        <th scope="col" className="py-xs px-md text-right">Value</th>
                        <th scope="col" className="py-xs px-md text-right">Unit</th>
                        <th scope="col" className="py-xs px-md text-right">Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { label: 'PM2.5', val: data.summary.pm25, unit: 'µg/m³' },
                        { label: 'PM10', val: data.summary.pm10, unit: 'µg/m³' },
                        { label: 'NO₂', val: data.summary.no2, unit: 'µg/m³' },
                        { label: 'SO₂', val: data.summary.so2, unit: 'µg/m³' },
                        { label: 'CO (mg/m³)', val: data.summary.co_mg_m3, unit: 'mg/m³' },
                        { label: 'O₃', val: data.summary.o3, unit: 'µg/m³' },
                      ].map((row) => (
                        <tr key={row.label} className="border-b border-outline last:border-b-0">
                          <td className="py-xs px-md text-on-surface">{row.label}</td>
                          <td className="py-xs px-md text-right text-on-surface">
                            {row.val !== null && row.val !== undefined ? row.val.toFixed(2) : '—'}
                          </td>
                          <td className="py-xs px-md text-right text-ink-muted">{row.unit}</td>
                          <td className="py-xs px-md text-right text-ink-muted">{data.summary.data_source_type}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-col gap-sm">
                <h2 className="font-title text-title-sm text-on-surface">Live Weather Strip</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 border border-outline divide-y sm:divide-y-0 sm:divide-x divide-outline bg-canvas font-mono text-mono-sm tabular-nums">
                  <div className="p-md flex flex-col gap-xs">
                    <span className="text-ink-muted">TEMP</span>
                    <span className="text-on-surface font-semibold">
                      {data.weather.temperature_2m != null ? `${data.weather.temperature_2m} °C` : '—'}
                    </span>
                  </div>
                  <div className="p-md flex flex-col gap-xs">
                    <span className="text-ink-muted">HUMIDITY</span>
                    <span className="text-on-surface font-semibold">
                      {data.weather.relative_humidity_2m != null ? `${data.weather.relative_humidity_2m}%` : '—'}
                    </span>
                  </div>
                  <div className="p-md flex flex-col gap-xs">
                    <span className="text-ink-muted">WIND (10m)</span>
                    <span className="text-on-surface font-semibold">
                      {data.weather.wind_speed_10m != null ? `${data.weather.wind_speed_10m} km/h` : '—'}
                    </span>
                  </div>
                  <div className="p-md flex flex-col gap-xs">
                    <span className="text-ink-muted">VISIBILITY</span>
                    <span className="text-on-surface font-semibold">
                      {data.weather.visibility != null ? `${Math.round(data.weather.visibility)} m` : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Nearest OpenAQ v3 Stations */}
            <div className="lg:col-span-6 p-xl flex flex-col gap-sm bg-surface">
              <div className="flex items-center justify-between gap-sm">
                <h2 className="font-title text-title-sm text-on-surface">
                  Nearest OpenAQ v3 Stations (25 km radius)
                </h2>
                <span className="font-mono text-mono-sm text-ink-muted">
                  /latest snapshot only (not 24h NAQI)
                </span>
              </div>

              {data.stations.length === 0 ? (
                <div className="border border-dashed border-outline bg-canvas p-lg font-mono text-mono-sm text-ink-muted">
                  No active monitors within 25 km — CAMS ~45 km fallback active.
                </div>
              ) : (
                <div className="border border-outline overflow-x-auto">
                  <table className="w-full border-collapse text-left font-mono text-mono-sm tabular-nums">
                    <thead>
                      <tr className="border-b border-outline bg-canvas text-ink-muted">
                        <th scope="col" className="py-xs px-md">Station</th>
                        <th scope="col" className="py-xs px-md text-right">Dist km</th>
                        <th scope="col" className="py-xs px-md text-right">Age</th>
                        <th scope="col" className="py-xs px-md text-right">PM2.5</th>
                        <th scope="col" className="py-xs px-md text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.stations.map((st) => {
                        const fresh = st.age_hr !== null && st.age_hr <= 24;
                        return (
                          <tr key={st.station_id} className="border-b border-outline last:border-b-0">
                            <td className="py-xs px-md text-on-surface">{st.name}</td>
                            <td className="py-xs px-md text-right text-on-surface">{st.d_km.toFixed(2)} km</td>
                            <td className="py-xs px-md text-right text-ink-muted">
                              {st.age_hr !== null ? `${st.age_hr.toFixed(1)}h` : '—'}
                            </td>
                            <td className="py-xs px-md text-right text-on-surface">
                              {st.pm25 !== null ? `${st.pm25.toFixed(1)} ${st.unit}` : '—'}
                            </td>
                            <td className={`py-xs px-md text-right ${fresh ? 'text-cpcb-good' : 'text-cpcb-moderate'}`}>
                              {fresh ? 'LIVE_SNAPSHOT' : 'STALE'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-auto border border-outline bg-canvas p-md font-mono text-mono-sm text-ink-muted">
                CAMS snapped grid bounds: [{data.location.cams_grid_bounds.join(', ')}] (~45 km grid)
              </div>
            </div>
          </section>

          {/* 24-Hour Outlook Chart (Recharts) */}
          <section aria-label="24-hour city outlook chart" className="p-xl flex flex-col gap-lg bg-surface">
            <div className="flex flex-wrap items-baseline justify-between gap-md">
              <div className="flex flex-col gap-xs">
                <h2 className="font-title text-title-sm text-on-surface">
                  24-Hour Exposure Outlook (UTC · MODEL_ESTIMATE ~45 km)
                </h2>
                <span className="font-mono text-mono-sm text-ink-muted">
                  Hourly Open-Meteo CAMS forecast evaluated with CPCB continuous breakpoints.
                </span>
              </div>
              {data.best_window && (
                <span className="font-mono text-mono-sm tabular-nums text-on-surface bg-canvas border border-dashed border-primary px-sm py-xs">
                  BEST WINDOW: {data.best_window.hour_ts?.slice(11, 16)} UTC ·{' '}
                  {data.best_window.exposure_band} (
                  {data.best_window.pm25 != null ? `${Math.round(data.best_window.pm25)} µg/m³` : 'N/A'})
                </span>
              )}
            </div>

            <div className="w-full h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 12, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-outline)" />
                  <XAxis
                    dataKey="hourLabel"
                    tick={{ fill: '#475569', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                    interval={2}
                  />
                  <YAxis
                    tick={{ fill: '#475569', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.14)' }}
                    contentStyle={{
                      backgroundColor: '#111822',
                      color: '#F1F5F9',
                      border: '1px solid #334155',
                      borderRadius: '2px',
                      fontFamily: 'IBM Plex Mono',
                      fontSize: '12px',
                    }}
                    formatter={(value: unknown, _name: unknown, props: { payload?: ChartDatum }) => [
                      `${String(value)} µg/m³ · ${props.payload?.band || ''} (${props.payload?.metricBasis || ''})`,
                      'PM2.5',
                    ]}
                  />
                  {bestChartLabel && (
                    <ReferenceArea
                      x1={bestChartLabel}
                      x2={bestChartLabel}
                      stroke="#0F172A"
                      strokeDasharray="4 3"
                      fill="#0F172A"
                      fillOpacity={0.1}
                    />
                  )}
                  <Bar dataKey="pm25" radius={[2, 2, 0, 0]} animationDuration={450}>
                    {chartData.map((entry, idx) => (
                      <Cell key={`${entry.hourLabel}-${idx}`} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-md pt-sm border-t border-outline font-mono text-mono-sm text-ink-muted">
              <span>{data.attribution}</span>
              <span>{data.disclaimer}</span>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
