import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import AreaSearchInput from '../components/AreaSearchInput';
import HexMapCanvas, { type BasemapMode } from '../components/HexMapCanvas';
import {
  ActionButton,
  IndeterminateBar,
  StatusBanner,
  type ActionState,
  type ToastNotice,
} from '../components/ui/ActionFeedback';
import { fetchGraph, fetchGrounds, fetchRecommend } from '../api/client';
import { CPCB_BAND_STYLE } from '../data/fallbackData';
import { getRoadCorridor } from '../data/roadCorridors';
import { evaluateRoadReadiness } from '../utils/roadReadiness';
import type { GraphResponse, GroundAssessment, Persona, RankedCandidate } from '../types/hexair';

interface MapPageProps {
  persona: Persona;
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  onOfflineChange: (offline: boolean) => void;
  onNotify?: (notice: ToastNotice) => void;
}

export default function MapPage({
  persona,
  selectedGroundId,
  onSelectGround,
  onOfflineChange,
  onNotify,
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

  const [refreshState, setRefreshState] = useState<ActionState>('idle');
  const [inspectorFlash, setInspectorFlash] = useState(false);
  const [statusNote, setStatusNote] = useState<{ tone: 'done' | 'error' | 'info'; message: string } | null>(null);
  const [whyPanel, setWhyPanel] = useState<'graph1' | 'footprint' | null>(null);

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

  const handleSelectGroundWithFlash = useCallback(
    (groundId: string) => {
      onSelectGround(groundId);
      setInspectorFlash(true);
      window.setTimeout(() => setInspectorFlash(false), 750);
      const chosen = grounds.find((g) => g.ground_id === groundId);
      if (chosen) {
        const road = getRoadCorridor(chosen.ground_id, chosen.name);
        const msg = `✓ SELECTED · ${road.roadName} · Res8 ${chosen.h3_res8} · ${chosen.confidence_tier} CONF`;
        setStatusNote({ tone: 'done', message: msg });
        onNotify?.({ id: `map-hex-${Date.now()}`, tone: 'info', message: msg });
      }
    },
    [grounds, onSelectGround, onNotify],
  );

  const handleRefreshMap = useCallback(async () => {
    if (!effectiveGroundId) return;
    setRefreshState('running');
    try {
      const [gRes, graphRes, recRes] = await Promise.all([
        fetchGrounds(persona),
        fetchGraph(effectiveGroundId),
        fetchRecommend(effectiveGroundId, persona),
      ]);
      setGrounds(gRes.data);
      setGraph(graphRes.data);
      setNextGround(recRes.data.recommendations?.[0] || null);
      onOfflineChange(gRes.offline || graphRes.offline || recRes.offline);
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const msg = `✓ DONE · ${now} · Refreshed ${gRes.data.length} hexes & Graph 1 edges`;
      setStatusNote({ tone: 'done', message: msg });
      setRefreshState('done');
      onNotify?.({ id: `map-ref-${Date.now()}`, tone: 'done', message: msg });
      window.setTimeout(() => setRefreshState('idle'), 2500);
    } catch (err) {
      const msg = `✕ Failed to refresh map data: ${err instanceof Error ? err.message : 'unknown error'}`;
      setStatusNote({ tone: 'error', message: msg });
      setRefreshState('error');
      onNotify?.({ id: `map-err-${Date.now()}`, tone: 'error', message: msg });
    }
  }, [effectiveGroundId, persona, onOfflineChange, onNotify]);

  const selectedGround = grounds.find((g) => g.ground_id === effectiveGroundId) || grounds[0];
  const selectedCorridor = selectedGround
    ? getRoadCorridor(selectedGround.ground_id, selectedGround.name)
    : null;
  const nextCorridor = nextGround ? getRoadCorridor(nextGround.ground_id, nextGround.name) : null;
  const readiness = selectedGround
    ? evaluateRoadReadiness({
        exposureBand: selectedGround.exposure_band,
        visibility: selectedGround.visibility,
        relativeHumidity: selectedGround.relative_humidity_2m,
        weatherCode: selectedGround.weather_code,
        flags: selectedGround.flags,
      })
    : null;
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
    <div className="flex-1 flex flex-col">
      <IndeterminateBar active={refreshState === 'running'} />
      {/* Cyber Hive Real-Time Overview KPI Strip */}
      <section aria-label="City telemetry KPI overview" className="grid grid-cols-2 lg:grid-cols-4 border-b border-outline bg-surface">
        <div className="p-md lg:px-xl border-r border-b lg:border-b-0 border-outline flex flex-col gap-xs">
          <span className="font-label text-label-xs uppercase text-ink-muted">MONITORED HEXES</span>
          <div className="flex items-baseline justify-between gap-sm">
            <span className="font-headline text-headline-md tabular-nums text-on-surface">{grounds.length} Corridors</span>
            <span className="font-mono text-mono-sm text-cpcb-good tabular-nums">{liveCount} LIVE · {camsCount} CAMS</span>
          </div>
        </div>
        <div className="p-md lg:px-xl lg:border-r border-b lg:border-b-0 border-outline flex flex-col gap-xs">
          <span className="font-label text-label-xs uppercase text-ink-muted">POLLUTION / FOG READINESS</span>
          <div className="flex items-baseline justify-between gap-sm">
            <span className={`font-headline text-headline-md tabular-nums ${bandMeta.textClass}`}>
              {readiness ? `${readiness.shortBadge} · ${bandMeta.label}` : bandMeta.label}
            </span>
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
          <span className="font-label text-label-xs uppercase text-ink-muted">ALTERNATE CORRIDOR</span>
          <div className="flex items-baseline justify-between gap-sm">
            <span className="font-title text-title-sm text-on-surface truncate">
              {nextCorridor ? nextCorridor.roadName : 'Use 24h Window'}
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
            onSelectGround={handleSelectGroundWithFlash}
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
            className="absolute top-lg left-lg z-10 bg-surface border border-outline rounded-none p-md flex flex-col gap-sm shadow-sm w-[260px]"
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
            <div className="flex flex-col gap-xs font-mono text-mono-sm">
              {[
                { id: 'map-layer-res8', label: 'H3 Res 8 (3D Hexes)', on: showRes8, toggle: () => setShowRes8((v) => !v) },
                { id: 'map-layer-res7', label: 'H3 Res 7 City Mosaic', on: showRes7, toggle: () => setShowRes7((v) => !v) },
                { id: 'map-layer-cams', label: 'CAMS Rect Bounds', on: showCamsRect, toggle: () => setShowCamsRect((v) => !v) },
                { id: 'map-layer-res4', label: 'Res 4 Scale Ref', on: showRes4, toggle: () => setShowRes4((v) => !v) },
                { id: 'map-layer-edges', label: 'Station Edges & Arc', on: showEdges, toggle: () => setShowEdges((v) => !v) },
              ].map((layer) => (
                <button
                  key={layer.id}
                  id={layer.id}
                  type="button"
                  aria-pressed={layer.on}
                  onClick={layer.toggle}
                  className={`flex items-center justify-between gap-sm px-sm py-1 border rounded-sm cursor-pointer transition-colors duration-150 ${
                    layer.on
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface text-ink-muted border-outline hover:bg-surface-subtle'
                  }`}
                >
                  <span>{layer.label}</span>
                  <span className="font-semibold">{layer.on ? '[ON]' : '[OFF]'}</span>
                </button>
              ))}
            </div>
          </aside>

          {/* Minimal Bottom-Left Map Legend Bar */}
          <div className="absolute bottom-lg left-lg z-10 bg-[#14181D] border border-[#242B33] px-md py-xs">
            <p className="font-mono text-mono-sm tabular-nums text-[#F1F5F9]">
              Delhi Streets · Pulse: corridor hub · Amber: Station→Corridor · Emerald arc: Alternate Road ({nextGround ? `${nextGround.straight_line_km} km` : 'none'})
            </p>
          </div>
        </section>

        {/* RIGHT: Inspector Rail (360px) */}
        <aside
          aria-label="Corridor and graph inspector"
          className={`w-full lg:w-[360px] shrink-0 bg-surface lg:border-l flex flex-col justify-between transition-all duration-200 ${
            inspectorFlash ? 'border-2 border-primary bg-[#EAF4EF]' : 'border-outline'
          }`}
        >
          <div className="flex flex-col">
            <section className="p-lg border-b border-outline flex flex-col gap-md bg-canvas">
              <div className="flex items-center justify-between gap-sm">
                <span className="font-label text-label-xs uppercase text-ink-muted">
                  SELECT DELHI ROAD CORRIDOR
                </span>
                <ActionButton
                  id="map-refresh-btn"
                  state={refreshState}
                  idleLabel="Refresh"
                  runningLabel="Syncing…"
                  doneLabel="✓ Synced"
                  errorLabel="✕ Failed"
                  variant="secondary"
                  onClick={() => void handleRefreshMap()}
                />
              </div>
              <AreaSearchInput
                grounds={grounds}
                selectedGroundId={effectiveGroundId}
                onSelectGround={handleSelectGroundWithFlash}
              />
              {statusNote && <StatusBanner tone={statusNote.tone} message={statusNote.message} />}

              {selectedGround && selectedCorridor && (
                <div className="flex flex-col gap-xs font-mono text-mono-sm tabular-nums text-ink-muted">
                  <span className="font-title text-title-sm text-on-surface">{selectedCorridor.roadName}</span>
                  <span>
                    {selectedCorridor.corridorTag} · {selectedGround.lat.toFixed(4)}° N, {selectedGround.lon.toFixed(4)}° E
                  </span>
                  <span className="text-on-surface">Res 8: {selectedGround.h3_res8}</span>
                  <span>
                    Res 4: {selectedGround.h3_res4_parent} ({selectedGround.res4_role || 'scale_illustration_only'})
                  </span>
                </div>
              )}

              {readiness && (
                <div className={`border px-sm py-xs font-mono text-mono-sm font-semibold ${readiness.bannerClasses}`}>
                  {readiness.shortBadge} · {readiness.label} (Fog: {readiness.fog.label}
                  {readiness.fog.visibilityM !== null ? ` · ${readiness.fog.visibilityM}m` : ''})
                </div>
              )}

              <div className="grid grid-cols-2 gap-sm">
                <div
                  className={`border border-outline border-l-4 ${bandMeta.borderLeftClass} bg-canvas px-sm py-sm flex flex-col gap-xs`}
                >
                  <span className="font-mono text-mono-sm text-ink-muted">POLLUTION</span>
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
              <div className="flex items-center justify-between gap-sm">
                <h2 className="font-title text-title-sm text-on-surface">
                  Graph 1 — Contributing Sources
                </h2>
                <button
                  type="button"
                  onClick={() => setWhyPanel((prev) => (prev === 'graph1' ? null : 'graph1'))}
                  className={`px-xs py-0.5 border rounded-sm font-mono text-mono-sm cursor-pointer transition-colors duration-150 ${
                    whyPanel === 'graph1'
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-canvas text-on-surface border-outline hover:border-primary'
                  }`}
                >
                  {whyPanel === 'graph1' ? '● Why' : 'Why?'}
                </button>
              </div>
              <AnimatePresence initial={false}>
                {whyPanel === 'graph1' && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="p-sm bg-canvas border-2 border-primary font-mono text-mono-sm text-ink-muted"
                  >
                    <strong className="text-on-surface block mb-xs">Why Graph 1 heuristic weights:</strong>
                    Blends exp(-d/4)*exp(-age/3)*tier*completeness solely for station attribution; confidence tier remains strict rule-based and decoupled from AQI band.
                  </motion.div>
                )}
              </AnimatePresence>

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
              <div className="flex items-center justify-between gap-sm">
                <h2 className="font-title text-title-sm text-on-surface">H3 &amp; Model Footprint</h2>
                <button
                  type="button"
                  onClick={() => setWhyPanel((prev) => (prev === 'footprint' ? null : 'footprint'))}
                  className={`px-xs py-0.5 border rounded-sm font-mono text-mono-sm cursor-pointer transition-colors duration-150 ${
                    whyPanel === 'footprint'
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-canvas text-on-surface border-outline hover:border-primary'
                  }`}
                >
                  {whyPanel === 'footprint' ? '● Why' : 'Why?'}
                </button>
              </div>
              <AnimatePresence initial={false}>
                {whyPanel === 'footprint' && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="p-sm bg-canvas border-2 border-primary font-mono text-mono-sm text-ink-muted"
                  >
                    <strong className="text-on-surface block mb-xs">Why snapped CAMS box + Res 4 disclaimer:</strong>
                    CAMS Global resolves on a rectangular 0.4°×0.4° (~44.5×39.1 km) lat/lon grid, NOT hexagonal H3 Res 4 (~1,770 km²). We show both shapes separately for spatial honesty.
                  </motion.div>
                )}
              </AnimatePresence>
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
              Inspect in Road Advisor →
            </Link>
          </div>
        </aside>
      </main>
    </div>
  );
}
