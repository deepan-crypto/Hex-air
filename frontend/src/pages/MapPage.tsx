import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import HexMapCanvas, { type BasemapMode } from '../components/HexMapCanvas';
import { fetchGraph, fetchGrounds, fetchRecommend } from '../api/client';
import { CPCB_BAND_STYLE } from '../data/fallbackData';
import type { GraphResponse, GroundAssessment, Persona, RankedCandidate } from '../types/hexair';

interface MapPageProps {
  persona: Persona;
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  onOfflineChange: (offline: boolean) => void;
}

export default function MapPage({
  persona,
  selectedGroundId,
  onSelectGround,
  onOfflineChange,
}: MapPageProps) {
  const [grounds, setGrounds] = useState<GroundAssessment[]>([]);
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [nextGround, setNextGround] = useState<RankedCandidate | null>(null);

  const [basemapMode, setBasemapMode] = useState<BasemapMode>('cyber_dark');
  const [showRes8, setShowRes8] = useState(true);
  const [showRes7, setShowRes7] = useState(true);
  const [showCamsRect, setShowCamsRect] = useState(true);
  const [showRes4, setShowRes4] = useState(false);
  const [showEdges, setShowEdges] = useState(true);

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
      fetchGraph(effectiveGroundId),
      fetchRecommend(effectiveGroundId, persona),
    ]).then(([graphRes, recRes]) => {
      if (cancelled) return;
      setGraph(graphRes.data);
      setNextGround(recRes.data.recommendations?.[0] || null);
      onOfflineChange(graphRes.offline || recRes.offline);
    });
    return () => {
      cancelled = true;
    };
  }, [effectiveGroundId, persona, onOfflineChange]);

  const selectedGround = grounds.find((g) => g.ground_id === effectiveGroundId) || grounds[0];
  const bandMeta =
    CPCB_BAND_STYLE[selectedGround?.exposure_band || 'INSUFFICIENT_DATA'] ||
    CPCB_BAND_STYLE.INSUFFICIENT_DATA;

  const camsBoxText = useMemo(() => {
    const b = graph?.cams_grid_bounds || selectedGround?.cams_grid_bounds;
    if (!b || b.length < 4) return '28.40–28.80°N, 77.00–77.40°E';
    return `${b[0].toFixed(2)}–${b[2].toFixed(2)}°N, ${b[1].toFixed(2)}–${b[3].toFixed(2)}°E`;
  }, [graph, selectedGround]);

  const liveCount = grounds.filter((g) => g.data_source_type === 'LIVE').length;
  const camsCount = grounds.length - liveCount;

  return (
    <div className="flex-1 flex flex-col animate-fade-in-up">
      {/* Cyber Hive Real-Time Overview KPI Strip */}
      <section aria-label="City telemetry KPI overview" className="grid grid-cols-2 lg:grid-cols-4 border-b border-outline bg-surface">
        <div className="p-md lg:px-xl border-r border-b lg:border-b-0 border-outline flex flex-col gap-xs">
          <span className="font-label text-label-xs uppercase text-ink-muted">MONITORED HEXES</span>
          <div className="flex items-baseline justify-between gap-sm">
            <span className="font-headline text-headline-md tabular-nums text-on-surface">{grounds.length} Grounds</span>
            <span className="font-mono text-mono-sm text-cpcb-good tabular-nums">{liveCount} LIVE · {camsCount} CAMS</span>
          </div>
        </div>
        <div className="p-md lg:px-xl lg:border-r border-b lg:border-b-0 border-outline flex flex-col gap-xs">
          <span className="font-label text-label-xs uppercase text-ink-muted">SELECTED EXPOSURE</span>
          <div className="flex items-baseline justify-between gap-sm">
            <span className={`font-headline text-headline-md tabular-nums ${bandMeta.textClass}`}>{bandMeta.label}</span>
            <span className="font-mono text-mono-sm text-ink-muted tabular-nums">
              {selectedGround?.pm25 != null ? `${Math.round(selectedGround.pm25)} µg/m³` : 'N/A'}
            </span>
          </div>
        </div>
        <div className="p-md lg:px-xl border-r border-outline flex flex-col gap-xs">
          <span className="font-label text-label-xs uppercase text-ink-muted">DATA CONFIDENCE</span>
          <div className="flex items-baseline justify-between gap-sm">
            <span className="font-headline text-headline-md tabular-nums text-on-surface">
              {selectedGround?.confidence_tier || 'INSUFFICIENT_DATA'}
            </span>
            <span className="font-mono text-mono-sm text-ink-muted tabular-nums">
              {selectedGround?.nearest_station_km != null ? `${selectedGround.nearest_station_km} km` : 'CAMS 45 km'}
            </span>
          </div>
        </div>
        <div className="p-md lg:px-xl flex flex-col gap-xs">
          <span className="font-label text-label-xs uppercase text-ink-muted">NEXT BEST GROUND</span>
          <div className="flex items-baseline justify-between gap-sm">
            <span className="font-title text-title-sm text-on-surface truncate">
              {nextGround ? nextGround.name : 'Use 24h Window'}
            </span>
            <span className="font-mono text-mono-sm text-cpcb-moderate tabular-nums shrink-0">
              {nextGround ? `${nextGround.straight_line_km} km` : '—'}
            </span>
          </div>
        </div>
      </section>

      <main className="flex-1 flex flex-col lg:flex-row">
        {/* LEFT: Real Delhi NCR Street + H3 City Mapping Viewport */}
        <section
          aria-label="Delhi NCR geospatial H3 and station graph map"
          className="relative flex-1 bg-map-canvas overflow-hidden h-[540px] lg:h-[720px]"
        >
          <HexMapCanvas
            grounds={grounds}
            selectedGroundId={effectiveGroundId}
            onSelectGround={onSelectGround}
            basemapMode={basemapMode}
            showRes8={showRes8}
            showRes7={showRes7}
            showCamsRect={showCamsRect}
            showRes4={showRes4}
            showEdges={showEdges}
            edges={graph?.edges || []}
            nextGround={nextGround}
            pitch={42}
            zoom={11.3}
          />

          {/* Compact Flat Floating Map Control Panel */}
          <aside
            aria-label="Map layer controls"
            className="absolute top-lg left-lg z-10 bg-surface/95 backdrop-blur-xs border border-outline rounded-none p-md flex flex-col gap-sm shadow-sm"
          >
            <div className="flex items-center justify-between gap-md">
              <span className="font-label text-label-xs uppercase text-ink-muted">MAP LAYERS</span>
              <div className="inline-flex border border-outline rounded-sm overflow-hidden">
                <button
                  type="button"
                  onClick={() => setBasemapMode('cyber_dark')}
                  className={`px-xs py-0.5 font-mono text-mono-sm cursor-pointer ${
                    basemapMode === 'cyber_dark' ? 'bg-primary text-on-primary' : 'bg-surface text-ink-muted'
                  }`}
                >
                  Cyber
                </button>
                <button
                  type="button"
                  onClick={() => setBasemapMode('city_street')}
                  className={`px-xs py-0.5 font-mono text-mono-sm border-l border-outline cursor-pointer ${
                    basemapMode === 'city_street' ? 'bg-primary text-on-primary' : 'bg-surface text-ink-muted'
                  }`}
                >
                  Street
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-xs font-mono text-mono-sm text-on-surface">
              <label className="inline-flex items-center gap-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={showRes8}
                  onChange={(e) => setShowRes8(e.target.checked)}
                  className="rounded-sm border-outline text-primary"
                />
                <span>H3 Res 8 (3D Hexes)</span>
              </label>
              <label className="inline-flex items-center gap-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={showRes7}
                  onChange={(e) => setShowRes7(e.target.checked)}
                  className="rounded-sm border-outline text-primary"
                />
                <span>H3 Res 7 City Mosaic</span>
              </label>
              <label className="inline-flex items-center gap-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCamsRect}
                  onChange={(e) => setShowCamsRect(e.target.checked)}
                  className="rounded-sm border-outline text-primary"
                />
                <span>CAMS Rect Bounds</span>
              </label>
              <label className="inline-flex items-center gap-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={showRes4}
                  onChange={(e) => setShowRes4(e.target.checked)}
                  className="rounded-sm border-outline text-primary"
                />
                <span>Res 4 Scale Ref</span>
              </label>
              <label className="inline-flex items-center gap-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={showEdges}
                  onChange={(e) => setShowEdges(e.target.checked)}
                  className="rounded-sm border-outline text-primary"
                />
                <span>Station Edges &amp; Arc</span>
              </label>
            </div>
          </aside>

          {/* Minimal Bottom-Left Map Legend Bar */}
          <div className="absolute bottom-lg left-lg z-10 bg-map-surface/95 border border-map-road px-md py-xs">
            <p className="font-mono text-mono-sm tabular-nums text-on-primary">
              CARTO Delhi Streets · Radar pulse: target hub · Yellow: Station→Ground · Cyan→Green arc: Next Ground ({nextGround ? `${nextGround.straight_line_km} km` : 'none'})
            </p>
          </div>
        </section>

        {/* RIGHT: Inspector Rail (340px) */}
        <aside
          aria-label="Zone and graph inspector"
          className="w-full lg:w-[340px] shrink-0 bg-surface lg:border-l border-outline flex flex-col justify-between"
        >
          <div className="flex flex-col">
            <section className="p-lg border-b border-outline flex flex-col gap-md bg-hero-gradient">
              <div className="flex flex-col gap-xs">
                <label htmlFor="map-ground-select" className="font-label text-label-xs uppercase text-ink-muted">
                  SELECTED GROUND
                </label>
                <select
                  id="map-ground-select"
                  value={effectiveGroundId}
                  onChange={(e) => onSelectGround(e.target.value)}
                  className="bg-surface border border-outline rounded-sm px-sm py-xs font-title text-title-sm text-on-surface cursor-pointer"
                >
                  {grounds.map((g) => (
                    <option key={g.ground_id} value={g.ground_id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>

              {selectedGround && (
                <div className="flex flex-col gap-xs font-mono text-mono-sm tabular-nums text-ink-muted">
                  <span>
                    {selectedGround.lat.toFixed(4)}° N, {selectedGround.lon.toFixed(4)}° E
                  </span>
                  <span className="text-on-surface">Res 8: {selectedGround.h3_res8}</span>
                  <span>
                    Res 4: {selectedGround.h3_res4_parent} ({selectedGround.res4_role || 'scale_illustration_only'})
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-sm">
                <div
                  className={`border border-outline border-l-4 ${bandMeta.borderLeftClass} bg-canvas px-sm py-sm flex flex-col gap-xs`}
                >
                  <span className="font-mono text-mono-sm text-ink-muted">EXPOSURE</span>
                  <span className="font-label text-label-xs text-on-surface">{bandMeta.label}</span>
                </div>
                <div className="border border-outline bg-canvas px-sm py-sm flex flex-col gap-xs">
                  <span className="font-mono text-mono-sm text-ink-muted">CONFIDENCE</span>
                  <span className="font-label text-label-xs text-on-surface">
                    {selectedGround?.confidence_tier || 'INSUFFICIENT_DATA'}
                  </span>
                </div>
              </div>
            </section>

            {/* Section 2: Graph 1 — Contributing Sources */}
            <section className="p-lg border-b border-outline flex flex-col gap-md">
              <h2 className="font-title text-title-sm text-on-surface">
                Graph 1 — Contributing Sources
              </h2>

              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-outline">
                    <th scope="col" className="py-xs pr-xs font-label text-label-xs text-ink-muted uppercase">
                      SOURCE
                    </th>
                    <th scope="col" className="py-xs px-xs font-label text-label-xs text-ink-muted uppercase text-right">
                      DIST
                    </th>
                    <th scope="col" className="py-xs px-xs font-label text-label-xs text-ink-muted uppercase text-right">
                      AGE
                    </th>
                    <th scope="col" className="py-xs pl-xs font-label text-label-xs text-ink-muted uppercase text-right">
                      WT
                    </th>
                  </tr>
                </thead>
                <tbody className="font-mono text-mono-sm tabular-nums text-on-surface">
                  {(graph?.edges || []).map((edge) => (
                    <tr key={edge.station_id} className="border-b border-outline">
                      <td className="py-sm pr-xs">
                        {edge.station_id} ({edge.data_source_type === 'MODEL_ESTIMATE' ? 'MODEL' : 'LIVE'})
                      </td>
                      <td className="py-sm px-xs text-right">
                        {edge.data_source_type === 'MODEL_ESTIMATE' ? 'snap' : `${edge.d_km.toFixed(1)} km`}
                      </td>
                      <td className="py-sm px-xs text-right text-ink-muted">
                        {edge.age_hr < 1 ? `${Math.round(edge.age_hr * 60)}m` : `${edge.age_hr.toFixed(1)}h`}
                      </td>
                      <td className="py-sm pl-xs text-right">{(edge.contribution_pct / 100).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="font-mono text-mono-sm text-ink-muted">
                Heuristic blend weight only · is_calibrated_probability:{' '}
                {String(graph?.is_calibrated_probability ?? false)}
              </p>
            </section>

            {/* Section 3: H3 & Model Footprint */}
            <section className="p-lg border-b border-outline flex flex-col gap-md">
              <h2 className="font-title text-title-sm text-on-surface">H3 &amp; Model Footprint</h2>
              <dl className="flex flex-col gap-sm">
                <div className="flex flex-col gap-xs pb-sm border-b border-outline">
                  <dt className="font-label text-label-xs uppercase text-ink-muted">CAMS Snapped Box</dt>
                  <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{camsBoxText}</dd>
                </div>
                <div className="flex flex-col gap-xs">
                  <dt className="font-label text-label-xs uppercase text-ink-muted">Metric Basis</dt>
                  <dd className="font-mono text-mono-sm tabular-nums text-on-surface">
                    {selectedGround?.metric_basis || 'INSUFFICIENT_FOR_NAQI'}
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          <div className="p-lg">
            <Link
              to="/advisor"
              className="w-full inline-flex items-center justify-center px-lg py-md bg-primary text-on-primary rounded-sm border border-primary font-label text-label-xs hover:opacity-90 transition-opacity duration-150"
            >
              Inspect in Advisor →
            </Link>
          </div>
        </aside>
      </main>
    </div>
  );
}
