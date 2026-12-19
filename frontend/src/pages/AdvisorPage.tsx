import { useEffect, useMemo, useState } from 'react';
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
import { fetchGrounds, fetchRecommend, fetchWindows } from '../api/client';
import { CPCB_BAND_STYLE, CONFIDENCE_BADGE_GLYPH } from '../data/fallbackData';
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
}

interface ChartDatum {
  hourLabel: string;
  pm25: number;
  band: string;
  sourceType: string;
  metricBasis: string;
  fill: string;
  isBest: boolean;
}

export default function AdvisorPage({
  persona,
  selectedGroundId,
  onSelectGround,
  onOfflineChange,
}: AdvisorPageProps) {
  const [grounds, setGrounds] = useState<GroundAssessment[]>([]);
  const [recommend, setRecommend] = useState<RecommendResponse | null>(null);
  const [windows, setWindows] = useState<WindowsResponse | null>(null);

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

  const selectedGround =
    grounds.find((g) => g.ground_id === effectiveGroundId) || grounds[0];

  const chartData: ChartDatum[] = useMemo(() => {
    if (!windows?.slots?.length) return [];
    const bestTs = windows.best_window?.hour_ts;
    return windows.slots.slice(0, 24).map((slot) => {
      const band = slot.exposure_band || 'INSUFFICIENT_DATA';
      const meta = CPCB_BAND_STYLE[band] || CPCB_BAND_STYLE.INSUFFICIENT_DATA;
      const hourLabel = slot.hour_ts?.slice(11, 16) || '';
      return {
        hourLabel,
        pm25: Math.round(slot.pm25 ?? 0),
        band,
        sourceType: slot.data_source_type,
        metricBasis: slot.metric_basis,
        fill: meta.hex,
        isBest: Boolean(bestTs && slot.hour_ts === bestTs),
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
        Loading ground assessments...
      </main>
    );
  }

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
    <div className="flex-1 flex flex-col animate-fade-in-up">
      {/* 2. SUB-HEADER / GROUND SELECTOR STRIP */}
      <section
        aria-label="Selected ground and provenance"
        className="bg-surface border-b border-outline px-xl py-md flex flex-wrap items-center justify-between gap-md"
      >
        <div className="flex flex-wrap items-center gap-lg">
          <div className="relative inline-flex items-center">
            <label htmlFor="ground-select" className="sr-only">
              Select ground
            </label>
            <select
              id="ground-select"
              value={selectedGround.ground_id}
              onChange={(e) => onSelectGround(e.target.value)}
              className="appearance-none bg-canvas border border-outline rounded-sm pl-md pr-2xl py-xs font-mono text-mono-sm tabular-nums text-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
            >
              {grounds.map((g) => (
                <option key={g.ground_id} value={g.ground_id}>
                  {g.name} · Res8 {g.h3_res8} · {g.provenance}
                </option>
              ))}
            </select>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
              className="pointer-events-none absolute right-sm text-ink-muted"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
          <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
            Max radius: {maxKm.toFixed(1)} km (straight-line)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-lg">
          <span className="font-mono text-mono-sm tabular-nums text-on-surface bg-canvas border border-outline px-sm py-xs">
            {sourceSummary}
          </span>
          <span className="font-body text-body-md text-ink-muted">
            Decision-support prototype — not medical advice.
          </span>
        </div>
      </section>

      {/* 3. MAIN 2-COLUMN EDITORIAL GRID (8 cols left / 4 cols right) */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN: 8 COLS */}
        <div className="lg:col-span-8 lg:border-r lg:border-outline flex flex-col">
          {/* Verdict Hero Row with subtle CPCB accent wash */}
          <section
            aria-label="Exposure band and data confidence"
            className="grid grid-cols-1 md:grid-cols-12 border-b border-outline"
          >
            {/* Left block: Exposure Band */}
            <div
              className="md:col-span-7 p-xl md:border-r md:border-outline flex flex-col justify-between gap-md transition-colors duration-200"
              style={{
                backgroundImage: `linear-gradient(125deg, ${bandMeta.hex}18 0%, transparent 62%)`,
              }}
            >
              <div className="flex flex-col gap-sm">
                <span className="font-label text-label-xs uppercase text-ink-muted">
                  {isElder
                    ? 'EXPOSURE BAND (CURRENT TARGET HOUR)'
                    : 'EXPOSURE BAND (2-HOUR PRACTICE PEAK)'}
                </span>
                <div className="flex items-stretch gap-md">
                  <div className={`w-1.5 ${bandMeta.barClass} shrink-0 transition-colors duration-200`} aria-hidden="true" />
                  <div className="flex flex-col gap-xs">
                    <h1 className="font-display text-display-lg text-on-surface tracking-tight">
                      {bandMeta.label}
                    </h1>
                    <span className={`font-mono text-mono-md tabular-nums ${bandMeta.textClass}`}>
                      {selectedGround.verdict}
                    </span>
                  </div>
                </div>
              </div>
              <p className="font-body text-body-md text-ink-muted max-w-prose">
                {selectedGround.advisory_note}
              </p>
            </div>

            {/* Right block: Data Confidence (INDEPENDENT) */}
            <div className="md:col-span-5 p-xl flex flex-col justify-between gap-md bg-hero-gradient">
              <div className="flex flex-col gap-sm">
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
              </div>
              <p className="font-mono text-mono-sm tabular-nums text-ink-muted leading-relaxed">
                {selectedGround.confidence_reason}
              </p>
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
            {(selectedGround.flags || []).map((flag) => (
              <span
                key={flag}
                className="inline-flex items-center px-sm py-xs bg-surface text-on-surface border border-outline rounded-none font-mono text-mono-sm tabular-nums transition-colors duration-150 hover:bg-surface-subtle"
              >
                {flag}
              </span>
            ))}
          </section>

          {/* 24-Hour Exposure Window Chart (Recharts) */}
          <section
            aria-label="24-hour exposure window chart"
            className="p-xl flex-1 flex flex-col justify-between gap-lg bg-surface"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-md">
              <h2 className="font-title text-title-sm text-on-surface">
                Next 24 Hours · Hourly Exposure Profile (UTC)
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
                    tick={{ fill: '#5B636C', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                    axisLine={{ stroke: '#D8DCE0' }}
                    tickLine={false}
                    interval={2}
                  />
                  <YAxis
                    tick={{ fill: '#5B636C', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                    axisLine={{ stroke: '#D8DCE0' }}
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

        {/* RIGHT COLUMN: 4 COLS (Candidate Grounds · Pareto Ranked) */}
        <aside aria-label="Candidate grounds Pareto ranked" className="lg:col-span-4 flex flex-col justify-between bg-surface">
          <div className="flex flex-col">
            <div className="px-xl py-lg border-b border-outline flex flex-col gap-xs">
              <h2 className="font-title text-title-sm text-on-surface">
                Nearby Alternatives (straight-line km)
              </h2>
              <p className="font-mono text-mono-sm text-ink-muted">
                3D Pareto filter · Confidence-guarded · No Dijkstra
              </p>
            </div>

            {topRec ? (
              <div
                onClick={() => onSelectGround(topRec.ground_id)}
                className="mx-xl mt-lg p-lg bg-surface-subtle border border-outline flex flex-col gap-sm cursor-pointer transition-all duration-150 hover:border-primary hover:-translate-y-0.5"
              >
                <div className="flex items-baseline justify-between gap-sm">
                  <span className="font-title text-title-sm text-on-surface">1. {topRec.name}</span>
                  <span className="font-mono text-mono-sm tabular-nums text-on-surface">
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
                    ? 'Promoted LOW_CONFIDENCE_FALLBACK (no HIGH/MEDIUM options qualified).'
                    : isElder
                      ? '1+ band cleaner · Seating · Flat path (click to inspect)'
                      : '1+ band cleaner · Pitch · Lighting (click to inspect)'}
                </p>
              </div>
            ) : (
              <div className="mx-xl mt-lg p-lg bg-canvas border border-outline flex flex-col gap-xs">
                <span className="font-title text-title-sm text-on-surface">
                  No cleaner alternative within {maxKm.toFixed(1)} km
                </span>
                <p className="font-body text-body-md text-ink-muted">
                  Check the 24-hour exposure chart for lower-exposure upcoming windows.
                </p>
              </div>
            )}

            <div className="px-xl py-lg">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-outline">
                    <th scope="col" className="py-sm pr-sm font-label text-label-xs text-ink-muted uppercase">
                      Candidate
                    </th>
                    <th scope="col" className="py-sm font-label text-label-xs text-ink-muted uppercase text-right">
                      Filter Code
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rejectedList.slice(0, 6).map((row) => (
                    <tr key={row.ground_id} className="border-b border-outline">
                      <td className="py-md pr-sm font-body text-body-md tabular-nums text-on-surface">
                        {row.name} — {row.straight_line_km.toFixed(1)} km
                      </td>
                      <td className="py-md font-mono text-mono-sm text-ink-muted text-right">
                        {(row.rejection_codes || [])[0] || 'FILTERED'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="border-t border-outline px-xl py-lg bg-canvas flex flex-col gap-sm">
            <h3 className="font-label text-label-xs uppercase text-ink-muted">
              Low-Confidence Fallbacks (excluded from primary slot)
            </h3>
            {lowFallbacks.length > 0 ? (
              lowFallbacks.map((fb) => (
                <div key={fb.ground_id} className="border border-dashed border-outline bg-surface p-md flex flex-col gap-xs">
                  <span className="font-body text-body-md tabular-nums text-on-surface">
                    {fb.name} — {fb.straight_line_km.toFixed(1)} km · {fb.exposure_band} · {fb.confidence_tier} CONF
                  </span>
                  <span className="font-mono text-mono-sm text-ink-muted">
                    {fb.guard_tag || 'LOW_CONFIDENCE_CANDIDATE'}
                  </span>
                </div>
              ))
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
