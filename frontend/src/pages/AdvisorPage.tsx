import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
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
import AreaSearchInput from '../components/AreaSearchInput';
import CityLookupBox, { type CitySelectionPayload } from '../components/CityLookupBox';
import {
  ActionButton,
  IndeterminateBar,
  StatusBanner,
  type ActionState,
  type ToastNotice,
} from '../components/ui/ActionFeedback';
import { fetchGraph, fetchGrounds, fetchRecommend, fetchWindows } from '../api/client';
import { CPCB_BAND_STYLE, CONFIDENCE_BADGE_GLYPH } from '../data/fallbackData';
import { getPersonaUiMeta, getRoadCorridor, mapRoadCodeLabel } from '../data/roadCorridors';
import {
  DELHI_CORRIDOR_SCOPE_NOTE,
  ROAD_READINESS_HONESTY_NOTE,
  classifyImdFog,
  evaluateRoadReadiness,
} from '../utils/roadReadiness';
import type {
  GroundAssessment,
  Persona,
  RecommendResponse,
  WindowsResponse,
} from '../types/hexair';

interface AdvisorPageProps {
  persona: Persona;
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  onOfflineChange: (offline: boolean) => void;
  onNotify?: (notice: ToastNotice) => void;
}

interface ChartDatum {
  hourLabel: string;
  pm25: number;
  band: string;
  sourceType: string;
  metricBasis: string;
  fill: string;
  isBest: boolean;
  visibilityM: number | null;
  fogLabel: string;
}

export default function AdvisorPage({
  persona,
  selectedGroundId,
  onSelectGround,
  onOfflineChange,
  onNotify,
}: AdvisorPageProps) {
  const [grounds, setGrounds] = useState<GroundAssessment[]>([]);
  const [recommend, setRecommend] = useState<RecommendResponse | null>(null);
  const [windows, setWindows] = useState<WindowsResponse | null>(null);
  const [refreshState, setRefreshState] = useState<ActionState>('idle');
  const [statusNote, setStatusNote] = useState<{ tone: 'done' | 'error' | 'info'; message: string } | null>(null);
  const [showParetoWhy, setShowParetoWhy] = useState<boolean>(false);
  const navigate = useNavigate();

  const handleExploreCity = useCallback(
    (payload: CitySelectionPayload) => {
      const qs = new URLSearchParams({ city: payload.city });
      if (payload.lat !== undefined && payload.lon !== undefined) {
        qs.set('lat', String(payload.lat));
        qs.set('lon', String(payload.lon));
      }
      if (payload.label) qs.set('label', payload.label);
      if (payload.admin1) qs.set('admin1', payload.admin1);
      if (payload.country) qs.set('country', payload.country);
      if (payload.timezone) qs.set('timezone', payload.timezone);
      navigate(`/explore?${qs.toString()}`);
    },
    [navigate],
  );

  const isElder = persona === 'elder';
  const maxKm = isElder ? 3.0 : 10.0;

  useEffect(() => {
    let cancelled = false;
    fetchGrounds(persona).then((res) => {
      if (cancelled) return;
      setGrounds(res.data);
      onOfflineChange(res.offline);
    });
    return () => {
      cancelled = true;
    };
  }, [persona, onOfflineChange]);

  const effectiveGroundId = useMemo(() => {
    if (grounds.some((g) => g.ground_id === selectedGroundId)) return selectedGroundId;
    return grounds[0]?.ground_id || selectedGroundId;
  }, [grounds, selectedGroundId]);

  useEffect(() => {
    if (!effectiveGroundId) return;
    let cancelled = false;
    Promise.all([
      fetchRecommend(effectiveGroundId, persona, maxKm),
      fetchWindows(effectiveGroundId, persona),
    ]).then(([recRes, winRes]) => {
      if (cancelled) return;
      setRecommend(recRes.data);
      setWindows(winRes.data);
      onOfflineChange(recRes.offline || winRes.offline);
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveGroundId, persona, maxKm, onOfflineChange]);

  const handleRefresh = useCallback(async () => {
    if (!effectiveGroundId) return;
    setRefreshState('running');
    try {
      const [gRes, recRes, winRes] = await Promise.all([
        fetchGrounds(persona),
        fetchRecommend(effectiveGroundId, persona, maxKm),
        fetchWindows(effectiveGroundId, persona),
        fetchGraph(effectiveGroundId),
      ]);
      setGrounds(gRes.data);
      setRecommend(recRes.data);
      setWindows(winRes.data);
      onOfflineChange(gRes.offline || recRes.offline || winRes.offline);
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const msg = `✓ DONE · ${now} · Road Advisor refreshed (${getPersonaUiMeta(persona).label}, radius ${maxKm.toFixed(1)} km)`;
      setStatusNote({ tone: 'done', message: msg });
      setRefreshState('done');
      onNotify?.({ id: `adv-ref-${Date.now()}`, tone: 'done', message: msg });
      window.setTimeout(() => setRefreshState('idle'), 2500);
    } catch (err) {
      const msg = `✕ Failed to refresh corridor data: ${err instanceof Error ? err.message : 'unknown error'}`;
      setStatusNote({ tone: 'error', message: msg });
      setRefreshState('error');
      onNotify?.({ id: `adv-err-${Date.now()}`, tone: 'error', message: msg });
    }
  }, [effectiveGroundId, persona, maxKm, onOfflineChange, onNotify]);

  const handleSelectGround = (groundId: string) => {
    onSelectGround(groundId);
    const chosen = grounds.find((g) => g.ground_id === groundId);
    if (chosen) {
      const road = getRoadCorridor(chosen.ground_id, chosen.name);
      const msg = `✓ ACTIVE · Inspected ${road.roadName} · ${chosen.exposure_band} (${chosen.confidence_tier} CONF)`;
      setStatusNote({ tone: 'info', message: msg });
      onNotify?.({ id: `adv-sel-${Date.now()}`, tone: 'info', message: msg });
    }
  };

  const selectedGround =
    grounds.find((g) => g.ground_id === effectiveGroundId) || grounds[0];

  const chartData: ChartDatum[] = useMemo(() => {
    if (!windows?.slots?.length) return [];
    const bestTs = windows.best_window?.hour_ts;
    return windows.slots.slice(0, 24).map((slot) => {
      const band = slot.exposure_band || 'INSUFFICIENT_DATA';
      const meta = CPCB_BAND_STYLE[band] || CPCB_BAND_STYLE.INSUFFICIENT_DATA;
      const hourLabel = slot.hour_ts?.slice(11, 16) || '';
      const fog = classifyImdFog(slot.visibility, slot.relative_humidity_2m, slot.weather_code);
      return {
        hourLabel,
        pm25: Math.round(slot.pm25 ?? 0),
        band,
        sourceType: slot.data_source_type,
        metricBasis: slot.metric_basis,
        fill: meta.hex,
        isBest: Boolean(bestTs && slot.hour_ts === bestTs),
        visibilityM: fog.visibilityM,
        fogLabel: fog.label,
      };
    });
  }, [windows]);

  const bestChartLabel = useMemo(() => {
    const bestSlot = chartData.find((d) => d.isBest);
    return bestSlot ? bestSlot.hourLabel : undefined;
  }, [chartData]);

  if (!selectedGround) {
    return (
      <main className="flex-1 p-2xl font-mono text-mono-sm text-ink-muted">
        Loading Delhi road corridor assessments...
      </main>
    );
  }

  const selectedCorridor = getRoadCorridor(selectedGround.ground_id, selectedGround.name);
  const readiness = evaluateRoadReadiness({
    exposureBand: selectedGround.exposure_band,
    visibility: selectedGround.visibility,
    relativeHumidity: selectedGround.relative_humidity_2m,
    weatherCode: selectedGround.weather_code,
    flags: selectedGround.flags,
  });
  const personaMeta = getPersonaUiMeta(persona);
  const allFlags = Array.from(new Set([...(selectedGround.flags || []), ...readiness.fog.fogFlags]));

  const bandMeta =
    CPCB_BAND_STYLE[selectedGround.exposure_band || 'INSUFFICIENT_DATA'] ||
    CPCB_BAND_STYLE.INSUFFICIENT_DATA;
  const confGlyph =
    CONFIDENCE_BADGE_GLYPH[selectedGround.confidence_tier] ||
    CONFIDENCE_BADGE_GLYPH.INSUFFICIENT_DATA;

  const topRec = recommend?.recommendations?.[0] || null;
  const rejectedList = recommend?.rejected || [];
  const lowFallbacks = recommend?.low_confidence_fallbacks || [];

  const sourceSummary =
    selectedGround.data_source_type === 'LIVE'
      ? `SOURCE: LIVE · OPENAQ v3 · ${selectedGround.nearest_station_km ?? '—'} KM · ${selectedGround.last_updated_age_min ?? '—'}m AGO`
      : 'SOURCE: MODEL_ESTIMATE · CAMS ~45 KM GRID';

  return (
    <div className="flex-1 flex flex-col">
      <IndeterminateBar active={refreshState === 'running'} />
      {/* 1. CHECK ANY CITY WORKSPACE BAR */}
      <section
        aria-label="Check any city workspace bar"
        className="bg-canvas border-b border-outline px-xl py-md flex flex-col lg:flex-row lg:items-end justify-between gap-md"
      >
        <div className="flex-1 max-w-3xl">
          <CityLookupBox compact onSelectCity={handleExploreCity} />
        </div>
        <div className="flex items-center gap-sm shrink-0">
          <button
            type="button"
            onClick={() => document.getElementById('area-search-input')?.focus()}
            className="px-sm py-1 bg-surface border border-primary rounded-sm font-mono text-mono-sm text-on-surface hover:bg-surface-subtle cursor-pointer"
          >
            ● Delhi NCR Road Corridors (12 Curated)
          </button>
        </div>
      </section>

      {/* 2. SUB-HEADER / CORRIDOR SELECTOR STRIP */}
      <section
        aria-label="Selected Delhi road corridor and provenance"
        className="bg-surface border-b border-outline px-xl py-md flex flex-wrap items-center justify-between gap-md"
      >
        <div className="flex flex-wrap items-center gap-lg flex-1 min-w-[280px]">
          <div className="flex flex-col gap-xs w-full sm:w-[460px]">
            <span className="font-label text-label-xs uppercase text-ink-muted">
              Select Delhi Road Corridor
            </span>
            <AreaSearchInput
              grounds={grounds}
              selectedGroundId={selectedGround.ground_id}
              onSelectGround={handleSelectGround}
              showH3Meta
              className="w-full"
            />
          </div>
          <div className="flex flex-col gap-xs font-mono text-mono-sm tabular-nums text-ink-muted">
            <span>Max radius: {maxKm.toFixed(1)} km (straight-line)</span>
            <span>{DELHI_CORRIDOR_SCOPE_NOTE}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-md">
          <span className="font-mono text-mono-sm tabular-nums text-on-surface bg-canvas border border-outline px-sm py-xs">
            {sourceSummary}
          </span>
          <ActionButton
            id="advisor-refresh-btn"
            state={refreshState}
            idleLabel="Refresh"
            runningLabel="Refreshing…"
            doneLabel="✓ Updated"
            errorLabel="✕ Failed"
            variant="secondary"
            onClick={() => void handleRefresh()}
          />
        </div>
      </section>

      {statusNote && (
        <div className="px-xl py-sm bg-canvas border-b border-outline">
          <StatusBanner tone={statusNote.tone} message={statusNote.message} />
        </div>
      )}

      {/* 3. MAIN 2-COLUMN EDITORIAL GRID (8 cols left / 4 cols right) */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN: 8 COLS */}
        <div className="lg:col-span-8 lg:border-r lg:border-outline flex flex-col">
          {/* Combined Road Readiness Banner + 3 Hairline Blocks: POLLUTION | FOG | CONFIDENCE */}
          <section aria-label="Combined road readiness, pollution, fog, and data confidence" className="border-b border-outline">
            <div className={`px-xl py-lg border-b border-outline flex flex-wrap items-center justify-between gap-md ${readiness.bannerClasses}`}>
              <div className="flex flex-col gap-xs">
                <div className="flex flex-wrap items-center gap-sm">
                  <span className="px-sm py-0.5 bg-primary text-on-primary font-mono text-mono-sm font-semibold">
                    {readiness.shortBadge}
                  </span>
                  <h1 className="font-headline text-headline-md text-on-surface">
                    {readiness.label} — {selectedCorridor.roadName}
                  </h1>
                </div>
                <p className="font-body text-body-md text-on-surface">{readiness.summary}</p>
                <p className="font-mono text-[11px] text-ink-muted">{ROAD_READINESS_HONESTY_NOTE}</p>
              </div>
              <span className="font-mono text-mono-sm bg-surface border border-outline px-sm py-xs text-on-surface shrink-0">
                {personaMeta.label} · {personaMeta.windowLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12">
              {/* Block 1: POLLUTION (AQI) */}
              <div className="md:col-span-4 p-lg md:border-r md:border-outline flex flex-col justify-between gap-sm bg-surface">
                <span className="font-label text-label-xs uppercase text-ink-muted">
                  POLLUTION (CPCB AQI)
                </span>
                <div className="flex items-stretch gap-md">
                  <div className={`w-1.5 ${bandMeta.barClass} shrink-0`} aria-hidden="true" />
                  <div className="flex flex-col gap-xs">
                    <span className="font-headline text-headline-md text-on-surface">
                      {bandMeta.label}
                    </span>
                    <span className={`font-mono text-mono-sm tabular-nums ${bandMeta.textClass}`}>
                      PM2.5 {selectedGround.pm25 != null ? `${Math.round(selectedGround.pm25)} µg/m³` : 'N/A'} · {selectedGround.verdict}
                    </span>
                  </div>
                </div>
                <p className="font-body text-body-md text-ink-muted">{selectedGround.advisory_note}</p>
              </div>

              {/* Block 2: FOG (IMD VISIBILITY) */}
              <div className="md:col-span-4 p-lg md:border-r md:border-outline flex flex-col justify-between gap-sm bg-surface">
                <span className="font-label text-label-xs uppercase text-ink-muted">
                  FOG (IMD VISIBILITY)
                </span>
                <div className="flex items-stretch gap-md">
                  <div className={`w-1.5 ${readiness.fog.barClass} shrink-0`} aria-hidden="true" />
                  <div className="flex flex-col gap-xs">
                    <span className="font-headline text-headline-md text-on-surface">
                      {readiness.fog.label}
                    </span>
                    <span className={`font-mono text-mono-sm tabular-nums ${readiness.fog.textClass}`}>
                      Visibility:{' '}
                      {readiness.fog.visibilityM !== null ? `${readiness.fog.visibilityM} m` : 'UNKNOWN'}
                      {selectedGround.relative_humidity_2m != null
                        ? ` · RH ${selectedGround.relative_humidity_2m}%`
                        : ''}
                    </span>
                  </div>
                </div>
                <p className="font-mono text-mono-sm text-ink-muted">
                  {readiness.fog.fogFlags.length > 0
                    ? readiness.fog.fogFlags.join(' · ')
                    : 'Visibility threshold evaluated independently of AQI.'}
                </p>
              </div>

              {/* Block 3: DATA CONFIDENCE (INDEPENDENT) */}
              <div className="md:col-span-4 p-lg flex flex-col justify-between gap-sm bg-canvas">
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
                  {selectedGround.confidence_reason}
                </p>
              </div>
            </div>
          </section>

          {/* Quiet Metric Strip */}
          <div className="border-b border-outline bg-canvas px-xl py-sm flex flex-wrap items-center gap-x-lg gap-y-xs">
            <span className="font-mono text-mono-sm tabular-nums text-on-surface">
              METRIC BASIS: {selectedGround.metric_basis}
            </span>
            <span className="text-outline" aria-hidden="true">|</span>
            <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
              CPCB NAQI:{' '}
              {selectedGround.metric_basis === 'CPCB_NAQI_STATION_BASED'
                ? `${selectedGround.aqi ?? '—'} (ELIGIBLE)`
                : 'INSUFFICIENT_FOR_NAQI (<16h)'}
            </span>
            <span className="text-outline" aria-hidden="true">|</span>
            <span className="font-mono text-mono-sm tabular-nums text-on-surface">
              PM2.5: {selectedGround.pm25 != null ? `${Math.round(selectedGround.pm25)} µg/m³` : 'N/A'}
            </span>
            <span className="text-outline" aria-hidden="true">|</span>
            <span className="font-mono text-mono-sm tabular-nums text-on-surface">
              WHO 24H RATIO:{' '}
              {selectedGround.who_pm25_ratio != null ? `${selectedGround.who_pm25_ratio}×` : 'N/A'} (15 µg/m³ guideline)
            </span>
          </div>

          {/* Modifier Flags Row */}
          <section
            aria-label="Telemetry modifier flags"
            className="border-b border-outline px-xl py-md flex flex-wrap items-center gap-sm bg-surface"
          >
            {allFlags.map((rawFlag) => {
              const mapped = mapRoadCodeLabel(rawFlag);
              return (
                <span
                  key={rawFlag}
                  title={mapped.label !== mapped.rawCode ? `Backend flag: ${mapped.rawCode}` : undefined}
                  className="inline-flex items-center px-sm py-xs bg-surface text-on-surface border border-outline rounded-none font-mono text-mono-sm tabular-nums transition-colors duration-150 hover:bg-surface-subtle"
                >
                  {mapped.label}
                </span>
              );
            })}
          </section>

          {/* 24-Hour Exposure Window Chart (Recharts) */}
          <section
            aria-label="24-hour road pollution and fog outlook chart"
            className="p-xl flex-1 flex flex-col justify-between gap-lg bg-surface"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-md">
              <h2 className="font-title text-title-sm text-on-surface">
                Next 24h Road Pollution &amp; Fog Outlook (UTC)
              </h2>
              <div className="flex items-center gap-md">
                {windows?.best_window && (
                  <span className="font-mono text-mono-sm tabular-nums text-on-surface bg-canvas border border-dashed border-primary px-sm py-xs">
                    BEST WINDOW: {windows.best_window.hour_ts?.slice(11, 16)} ·{' '}
                    {windows.best_window.exposure_band} ({Math.round(windows.best_window.pm25 ?? 0)} µg/m³)
                  </span>
                )}
              </div>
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
                    formatter={(value: unknown, _name: unknown, props: { payload?: ChartDatum }) => {
                      const visPart =
                        props.payload?.visibilityM != null
                          ? ` · Vis ${props.payload.visibilityM}m (${props.payload.fogLabel})`
                          : '';
                      return [
                        `${String(value)} µg/m³ · ${props.payload?.band || ''}${visPart} (${props.payload?.metricBasis || ''})`,
                        'PM2.5 & Fog',
                      ];
                    }}
                  />
                  {bestChartLabel && (
                    <ReferenceArea
                      x1={bestChartLabel}
                      x2={bestChartLabel}
                      stroke="#38BDF8"
                      strokeDasharray="4 3"
                      fill="#38BDF8"
                      fillOpacity={0.12}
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

            <div className="flex flex-wrap items-center gap-lg pt-sm border-t border-outline">
              <span className="font-mono text-mono-sm text-ink-muted">CPCB BANDS (µg/m³):</span>
              {(['GOOD', 'SATISFACTORY', 'MODERATE', 'POOR', 'VERY_POOR', 'SEVERE'] as const).map((b) => (
                <span key={b} className="inline-flex items-center gap-xs font-mono text-mono-sm text-on-surface">
                  <span className={`w-2.5 h-2.5 ${CPCB_BAND_STYLE[b].barClass} inline-block`} aria-hidden="true" />
                  <span>{CPCB_BAND_STYLE[b].label}</span>
                </span>
              ))}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: 4 COLS (Alternate Delhi Roads · Pareto Ranked) */}
        <aside aria-label="Alternate Delhi roads Pareto ranked" className="lg:col-span-4 flex flex-col justify-between bg-surface">
          <div className="flex flex-col">
            <div className="px-xl py-lg border-b border-outline flex flex-col gap-xs">
              <div className="flex items-center justify-between gap-sm">
                <h2 className="font-title text-title-sm text-on-surface">
                  Alternate Delhi Roads (straight-line km)
                </h2>
                <button
                  type="button"
                  onClick={() => setShowParetoWhy((v) => !v)}
                  className={`px-sm py-0.5 border rounded-sm font-mono text-mono-sm cursor-pointer transition-colors duration-150 ${
                    showParetoWhy
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-canvas text-on-surface border-outline hover:border-primary'
                  }`}
                >
                  {showParetoWhy ? '● Why Pareto' : 'Why Pareto?'}
                </button>
              </div>
              <p className="font-mono text-mono-sm text-ink-muted">
                3D Pareto filter · Confidence-guarded · No Dijkstra
              </p>
              <AnimatePresence initial={false}>
                {showParetoWhy && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="mt-xs p-sm bg-canvas border-2 border-primary font-mono text-mono-sm text-on-surface flex flex-col gap-xs"
                  >
                    <span className="font-semibold">Why 3D Pareto + Confidence Guard (No Dijkstra):</span>
                    <span className="text-ink-muted">
                      Optimizes independently across (exposure_band_rank, confidence_tier_rank, straight_line_km) without collapsing distinct physical risks into arbitrary weights or hiding ~45 km model guesses in the primary slot.
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {topRec ? (() => {
              const recRoad = getRoadCorridor(topRec.ground_id, topRec.name);
              return (
                <button
                  type="button"
                  onClick={() => handleSelectGround(topRec.ground_id)}
                  className="mx-xl mt-lg p-lg text-left bg-surface border-2 border-primary flex flex-col gap-sm cursor-pointer transition-all duration-150 hover:bg-canvas active:scale-[0.99]"
                >
                  <div className="flex items-baseline justify-between gap-sm">
                    <span className="font-title text-title-sm text-on-surface">1. {recRoad.roadName}</span>
                    <span className="font-mono text-mono-sm tabular-nums text-on-primary bg-primary px-xs py-0.5 shrink-0">
                      {topRec.straight_line_km.toFixed(2)} km
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-sm font-mono text-mono-sm tabular-nums">
                    <span className="inline-flex items-center gap-xs text-on-surface">
                      <span
                        className={`w-2 h-2 ${(CPCB_BAND_STYLE[topRec.exposure_band || 'INSUFFICIENT_DATA'] || CPCB_BAND_STYLE.INSUFFICIENT_DATA).barClass} inline-block`}
                        aria-hidden="true"
                      />
                      <span>{topRec.exposure_band}</span>
                    </span>
                    <span className="text-outline" aria-hidden="true">·</span>
                    <span className="text-on-surface">{topRec.confidence_tier} CONF</span>
                    <span className="text-outline" aria-hidden="true">·</span>
                    <span className="text-on-surface">
                      PM2.5 {topRec.pm25 != null ? `${Math.round(topRec.pm25)} µg/m³` : 'N/A'}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-ink-muted">
                    {recommend?.fallback_promoted
                      ? 'Promoted LOW_CONFIDENCE_FALLBACK (no HIGH/MEDIUM corridors qualified).'
                      : isElder
                        ? '1+ band cleaner · Safe pullover · Paved shoulder (click to inspect)'
                        : '1+ band cleaner · Corridor lanes · Street lighting (click to inspect)'}
                  </p>
                </button>
              );
            })() : (
              <div className="mx-xl mt-lg p-lg bg-canvas border border-outline flex flex-col gap-xs">
                <span className="font-title text-title-sm text-on-surface">
                  No cleaner alternate road within {maxKm.toFixed(1)} km
                </span>
                <p className="font-body text-body-md text-ink-muted">
                  Check the 24-hour outlook chart for lower-hazard upcoming travel windows.
                </p>
              </div>
            )}

            <div className="px-xl py-lg">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-outline">
                    <th scope="col" className="py-sm pr-sm font-label text-label-xs text-ink-muted uppercase">
                      Corridor
                    </th>
                    <th scope="col" className="py-sm font-label text-label-xs text-ink-muted uppercase text-right">
                      Filter Code
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rejectedList.slice(0, 6).map((row) => {
                    const rowRoad = getRoadCorridor(row.ground_id, row.name);
                    const rawCode = (row.rejection_codes || [])[0] || 'FILTERED';
                    const mappedCode = mapRoadCodeLabel(rawCode);
                    return (
                      <tr key={row.ground_id} className="border-b border-outline">
                        <td className="py-md pr-sm font-body text-body-md tabular-nums text-on-surface">
                          {rowRoad.roadName} — {row.straight_line_km.toFixed(1)} km
                        </td>
                        <td
                          title={mappedCode.label !== mappedCode.rawCode ? `Backend code: ${mappedCode.rawCode}` : undefined}
                          className="py-md font-mono text-mono-sm text-ink-muted text-right"
                        >
                          {mappedCode.label}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border-t border-outline px-xl py-lg bg-canvas flex flex-col gap-sm">
            <h3 className="font-label text-label-xs uppercase text-ink-muted">
              Low-Confidence Fallbacks (excluded from primary slot)
            </h3>
            {lowFallbacks.length > 0 ? (
              lowFallbacks.map((fb) => {
                const fbRoad = getRoadCorridor(fb.ground_id, fb.name);
                return (
                  <div key={fb.ground_id} className="border border-dashed border-outline bg-surface p-md flex flex-col gap-xs">
                    <span className="font-body text-body-md tabular-nums text-on-surface">
                      {fbRoad.roadName} — {fb.straight_line_km.toFixed(1)} km · {fb.exposure_band} · {fb.confidence_tier} CONF
                    </span>
                    <span className="font-mono text-mono-sm text-ink-muted">
                      {fb.guard_tag || 'LOW_CONFIDENCE_CANDIDATE'}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="border border-dashed border-outline bg-surface p-md">
                <span className="font-mono text-mono-sm text-ink-muted">
                  No low-confidence fallbacks in current radius.
                </span>
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
