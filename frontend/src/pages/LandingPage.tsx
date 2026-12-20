import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import AreaSearchInput from '../components/AreaSearchInput';
import CityLookupBox, { type CitySelectionPayload } from '../components/CityLookupBox';
import HexMapCanvas, { type BasemapMode } from '../components/HexMapCanvas';
import {
  ActionButton,
  IndeterminateBar,
  StatusBanner,
  type ActionState,
  type ToastNotice,
} from '../components/ui/ActionFeedback';
import WhyH3Section from '../components/landing/WhyH3Section';
import ArchitectureSection from '../components/landing/ArchitectureSection';
import CoreFeaturesSection from '../components/landing/CoreFeaturesSection';
import { fetchGraph, fetchGrounds, fetchRecommend } from '../api/client';
import { CPCB_BAND_STYLE } from '../data/fallbackData';
import { getPersonaUiMeta, getRoadCorridor } from '../data/roadCorridors';
import {
  DELHI_CORRIDOR_SCOPE_NOTE,
  ROAD_READINESS_HONESTY_NOTE,
  evaluateRoadReadiness,
} from '../utils/roadReadiness';
import type { ConfidenceEdge, GroundAssessment, Persona, RankedCandidate } from '../types/hexair';

interface LandingPageProps {
  persona: Persona;
  onPersonaChange: (p: Persona) => void;
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  onOfflineChange: (offline: boolean) => void;
  onNotify?: (notice: ToastNotice) => void;
}

function AnimatedCount({ target, suffix = '' }: { target: number; suffix?: string }) {
  const [val, setVal] = useState(0);
  const ref = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let started = false;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !started) {
          started = true;
          const start = performance.now();
          const dur = 650;
          const step = (now: number) => {
            const p = Math.min(1, (now - start) / dur);
            const eased = 1 - (1 - p) ** 3;
            setVal(Math.round(target * eased));
            if (p < 1) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
          obs.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [target]);

  return (
    <span ref={ref} className="font-headline text-headline-md text-on-surface tabular-nums">
      {val}
      {suffix}
    </span>
  );
}

export default function LandingPage({
  persona,
  onPersonaChange,
  selectedGroundId,
  onSelectGround,
  onOfflineChange,
  onNotify,
}: LandingPageProps) {
  const [grounds, setGrounds] = useState<GroundAssessment[]>([]);
  const [edges, setEdges] = useState<ConfidenceEdge[]>([]);
  const [nextGround, setNextGround] = useState<RankedCandidate | null>(null);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('cyber_dark');
  const [showRes7, setShowRes7] = useState(true);
  const [showCamsRect, setShowCamsRect] = useState(true);
  const [showRes4, setShowRes4] = useState(false);
  const [refreshState, setRefreshState] = useState<ActionState>('idle');
  const [personaStatus, setPersonaStatus] = useState<string | null>(null);
  const [mapFlash, setMapFlash] = useState(false);
  const [statusNote, setStatusNote] = useState<{ tone: 'done' | 'error' | 'info'; message: string } | null>(null);
  const navigate = useNavigate();

  const handleCitySelect = useCallback(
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

  const loadGrounds = useCallback(
    async (targetPersona: Persona) => {
      const res = await fetchGrounds(targetPersona);
      setGrounds(res.data);
      onOfflineChange(res.offline);
      return res;
    },
    [onOfflineChange],
  );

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

  useEffect(() => {
    if (!selectedGroundId) return;
    let cancelled = false;
    Promise.all([
      fetchGraph(selectedGroundId),
      fetchRecommend(selectedGroundId, persona),
    ]).then(([graphRes, recRes]) => {
      if (cancelled) return;
      setEdges(graphRes.data.edges || []);
      setNextGround(recRes.data.recommendations?.[0] || null);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedGroundId, persona]);

  const active = grounds.find((g) => g.ground_id === selectedGroundId) || grounds[0];
  const activeCorridor = active ? getRoadCorridor(active.ground_id, active.name) : null;
  const activeReadiness = active
    ? evaluateRoadReadiness({
        exposureBand: active.exposure_band,
        visibility: active.visibility,
        relativeHumidity: active.relative_humidity_2m,
        weatherCode: active.weather_code,
        flags: active.flags,
      })
    : null;
  const bandMeta = CPCB_BAND_STYLE[active?.exposure_band || 'INSUFFICIENT_DATA'] || CPCB_BAND_STYLE.INSUFFICIENT_DATA;

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePersonaToggle = (nextPersona: Persona) => {
    onPersonaChange(nextPersona);
    setMapFlash(true);
    window.setTimeout(() => setMapFlash(false), 600);
    const meta = getPersonaUiMeta(nextPersona);
    const stamp = `Updated hex view: ${meta.shortLabel} · max ${meta.radiusLabel}`;
    setPersonaStatus(stamp);
    onNotify?.({
      id: `hero-persona-${Date.now()}`,
      tone: 'done',
      message: stamp,
    });
  };

  const handleRefreshTelemetry = async () => {
    setRefreshState('running');
    try {
      const [gRes, graphRes, recRes] = await Promise.all([
        loadGrounds(persona),
        selectedGroundId ? fetchGraph(selectedGroundId) : Promise.resolve(null),
        selectedGroundId ? fetchRecommend(selectedGroundId, persona) : Promise.resolve(null),
      ]);
      if (graphRes) setEdges(graphRes.data.edges || []);
      if (recRes) setNextGround(recRes.data.recommendations?.[0] || null);
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const msg = `✓ DONE · ${now} · Synced ${gRes.data.length} Delhi road corridors (${getPersonaUiMeta(persona).label})`;
      setStatusNote({ tone: 'done', message: msg });
      setRefreshState('done');
      onNotify?.({ id: `hero-refresh-${Date.now()}`, tone: 'done', message: msg });
      window.setTimeout(() => setRefreshState('idle'), 2500);
    } catch (err) {
      const msg = `✕ Failed to refresh corridor telemetry: ${err instanceof Error ? err.message : 'unknown error'}`;
      setStatusNote({ tone: 'error', message: msg });
      setRefreshState('error');
      onNotify?.({ id: `hero-err-${Date.now()}`, tone: 'error', message: msg });
    }
  };

  return (
    <div className="min-h-screen flex flex-col max-w-[1440px] mx-auto bg-surface border-x border-outline">
      {/* Top 2px Swiss structural hairline */}
      <div className="h-[2px] w-full bg-primary" aria-hidden="true" />

      {/* 1. STICKY TOP BAR (56px min-height, white, 1px bottom border) */}
      <header className="sticky top-0 z-30 min-h-[56px] bg-surface border-b border-outline px-xl flex flex-wrap items-center justify-between gap-lg">
        <div className="flex items-center gap-md">
          <button
            type="button"
            onClick={() => scrollToSection('top')}
            className="flex items-center gap-sm text-on-surface group cursor-pointer"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden="true"
              className="text-on-surface shrink-0 transition-transform duration-300 group-hover:rotate-30"
            >
              <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
            </svg>
            <span className="font-headline text-headline-md tracking-tight text-on-surface">hex-air-lane</span>
          </button>
          <span className="inline-flex items-center gap-xs font-mono text-mono-sm tabular-nums text-ink-muted border border-outline px-xs py-xs bg-canvas">
            <span className="relative flex h-2 w-2">
              <span className="animate-beacon absolute inline-flex h-full w-full rounded-full bg-cpcb-good opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cpcb-good" />
            </span>
            DELHI WINTER ROAD ADVISOR · AWS: hexair
          </span>
        </div>

        <nav aria-label="Page sections" className="hidden md:flex items-center gap-xl">
          {[
            { id: 'why-h3', label: 'Why H3' },
            { id: 'architecture', label: 'Architecture' },
            { id: 'features', label: 'Features' },
            { id: 'proof', label: 'Proof' },
          ].map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => scrollToSection(sec.id)}
              className="font-body text-body-md text-ink-muted hover:text-on-surface transition-colors duration-150 cursor-pointer"
            >
              {sec.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-sm">
          <Link
            to="/map"
            className="hidden sm:inline-flex items-center justify-center px-md py-xs bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs hover:bg-surface-subtle transition-colors duration-150"
          >
            City Map
          </Link>
          <Link
            to="/pipeline"
            className="inline-flex items-center justify-center px-md py-xs bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs hover:bg-surface-subtle transition-colors duration-150"
          >
            Pipeline
          </Link>
          <Link
            to="/advisor"
            className="inline-flex items-center justify-center px-md py-xs bg-primary text-on-primary rounded-sm border border-primary font-label text-label-xs hover:opacity-90 transition-all duration-150"
          >
            Enter App →
          </Link>
        </div>
      </header>

      <main id="top" className="flex-1 flex flex-col">
        {/* 2. HERO SECTION (Fits interactive 3D map preview above fold at 1440x900) */}
        <section aria-label="Hero and interactive map preview" className="border-b border-outline">
          <IndeterminateBar active={refreshState === 'running'} />
          <div className="px-xl py-lg bg-surface border-b border-outline grid grid-cols-1 lg:grid-cols-12 gap-lg items-end">
            <div className="lg:col-span-8 flex flex-col gap-sm">
              <motion.h1
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="font-display text-display-lg text-on-surface tracking-tight text-balance"
              >
                Can you take this road in Delhi winter fog &amp; pollution?
              </motion.h1>
              <motion.p
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: 0.08 }}
                className="font-body text-title-sm text-ink-muted max-w-prose text-pretty"
              >
                Combines live OpenAQ v3 + CAMS ~45 km pollution data with IMD visibility-based fog tiers across 12 Delhi road corridors — serverless on AWS.
              </motion.p>
              <span className="font-mono text-mono-sm text-ink-muted">
                {DELHI_CORRIDOR_SCOPE_NOTE}
              </span>
            </div>

            <div className="lg:col-span-4 flex flex-col gap-sm lg:items-end">
              {/* Sliding layoutId Persona Switcher */}
              <div role="group" aria-label="Preview persona" className="relative inline-flex border border-outline rounded-sm overflow-hidden bg-surface p-0.5">
                {(['elder', 'cricket'] as Persona[]).map((p) => {
                  const selected = persona === p;
                  return (
                    <button
                      key={p}
                      id={`hero-${p}`}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handlePersonaToggle(p)}
                      className={`relative z-10 px-md py-xs font-label text-label-xs transition-colors duration-150 cursor-pointer inline-flex items-center gap-xs ${
                        selected ? 'text-on-primary' : 'text-on-surface hover:text-ink-muted'
                      }`}
                    >
                      {selected && (
                        <motion.span
                          layoutId="hero-persona-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 bg-primary rounded-sm -z-10"
                        />
                      )}
                      {selected && <span aria-hidden="true">●</span>}
                      <span>{getPersonaUiMeta(p).label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-sm">
                <ActionButton
                  id="hero-refresh-btn"
                  state={refreshState}
                  idleLabel="Refresh Data"
                  runningLabel="Refreshing…"
                  doneLabel="✓ Synced"
                  errorLabel="✕ Failed"
                  variant="secondary"
                  onClick={handleRefreshTelemetry}
                />
                <Link
                  to="/advisor"
                  className="inline-flex items-center justify-center px-md py-xs bg-primary text-on-primary rounded-sm border border-primary font-label text-label-xs transition-all duration-150 hover:opacity-90"
                >
                  Enter App →
                </Link>
                <Link
                  to="/pipeline"
                  className="inline-flex items-center justify-center px-md py-xs bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs transition-colors duration-150 hover:bg-surface-subtle"
                >
                  View Live Pipeline
                </Link>
              </div>
              {personaStatus && (
                <span className="font-mono text-mono-sm text-[#14553E] bg-[#EAF4EF] border border-[#1F7A5A] px-sm py-0.5 rounded-sm">
                  {personaStatus}
                </span>
              )}
            </div>
          </div>

          {statusNote && (
            <div className="px-xl pt-md bg-canvas">
              <StatusBanner tone={statusNote.tone} message={statusNote.message} />
            </div>
          )}

          {/* Full-Width Framed Interactive 3D Map Viewport */}
          <div className="px-xl py-lg bg-canvas">
            <div
              className={`relative h-[520px] bg-map-canvas rounded-none overflow-hidden transition-all duration-200 ${
                mapFlash ? 'border-2 border-[#1F7A5A]' : 'border border-outline'
              }`}
            >
              <HexMapCanvas
                grounds={grounds}
                selectedGroundId={selectedGroundId}
                onSelectGround={onSelectGround}
                persona={persona}
                animateIntro
                basemapMode={basemapMode}
                showRes8
                showRes7={showRes7}
                showCamsRect={showCamsRect}
                showRes4={showRes4}
                showEdges
                edges={edges}
                nextGround={nextGround}
                pitch={42}
                zoom={11.1}
              />

              {/* Top-left Map Controls */}
              <div className="absolute top-lg left-lg z-10 bg-surface border border-outline p-md flex flex-col gap-xs shadow-sm">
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
                {[
                  { id: 'hero-layer-res7', label: 'H3 Res 7 City Mosaic', on: showRes7, toggle: () => setShowRes7((v) => !v) },
                  { id: 'hero-layer-cams', label: 'CAMS 0.4°×0.4° Rect Grid', on: showCamsRect, toggle: () => setShowCamsRect((v) => !v) },
                  { id: 'hero-layer-res4', label: 'H3 Res 4 (scale ref only)', on: showRes4, toggle: () => setShowRes4((v) => !v) },
                ].map((layer) => (
                  <button
                    key={layer.id}
                    id={layer.id}
                    type="button"
                    aria-pressed={layer.on}
                    onClick={layer.toggle}
                    className={`flex items-center justify-between gap-md px-sm py-1 border rounded-sm font-mono text-mono-sm cursor-pointer transition-colors duration-150 ${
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

              {/* Right-Edge Sharp White Floating Preview Panel with AnimatePresence Persona Morph */}
              <aside
                aria-label="Clicked hex telemetry preview"
                className="absolute top-lg right-lg z-10 w-[356px] max-w-[calc(100%-32px)] bg-surface border border-outline rounded-none p-lg flex flex-col gap-md shadow-sm"
              >
                <AreaSearchInput
                  grounds={grounds}
                  selectedGroundId={selectedGroundId}
                  onSelectGround={onSelectGround}
                />

                {active && activeCorridor && activeReadiness && (
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${active.ground_id}-${persona}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.16 }}
                      className="flex flex-col gap-sm"
                    >
                      <div className="flex flex-col gap-xs pb-xs border-b border-outline">
                        <div className="flex items-baseline justify-between gap-sm">
                          <h2 className="font-title text-title-sm text-on-surface">
                            {activeCorridor.roadName}
                          </h2>
                          <span className="font-mono text-mono-sm text-ink-muted shrink-0">
                            {activeCorridor.provenance}
                          </span>
                        </div>
                        <span className="font-mono text-mono-sm tabular-nums text-ink-muted">
                          {activeCorridor.corridorTag} · Res8 {active.h3_res8}
                        </span>
                      </div>

                      {/* Bold GO / CAUTION / DELAY / AVOID banner strip */}
                      <div className={`border px-sm py-xs flex items-center justify-between gap-sm ${activeReadiness.bannerClasses}`}>
                        <span className="font-label text-label-xs font-semibold">
                          {activeReadiness.shortBadge} · {activeReadiness.label}
                        </span>
                        <span className="font-mono text-[11px] shrink-0">
                          {getPersonaUiMeta(persona).shortLabel}
                        </span>
                      </div>

                      {/* Two separate mini cells: POLLUTION | FOG */}
                      <div className="grid grid-cols-2 gap-sm">
                        <div className={`border border-outline border-l-4 ${bandMeta.borderLeftClass} bg-canvas px-sm py-xs flex flex-col gap-xs`}>
                          <span className="font-mono text-[11px] text-ink-muted">POLLUTION</span>
                          <span className={`font-label text-label-xs ${bandMeta.textClass}`}>{bandMeta.label}</span>
                        </div>
                        <div className={`border border-outline border-l-4 ${activeReadiness.fog.borderLeftClass} bg-canvas px-sm py-xs flex flex-col gap-xs`}>
                          <span className="font-mono text-[11px] text-ink-muted">FOG (IMD)</span>
                          <span className={`font-label text-label-xs ${activeReadiness.fog.textClass}`}>
                            {activeReadiness.fog.label}
                            {activeReadiness.fog.visibilityM !== null ? ` · ${activeReadiness.fog.visibilityM}m` : ''}
                          </span>
                        </div>
                      </div>

                      {/* Independent Data Confidence + metrics */}
                      <div className="flex items-center justify-between gap-sm pt-xs border-t border-outline font-mono text-mono-sm tabular-nums">
                        <span className="text-on-surface font-semibold">CONFIDENCE: {active.confidence_tier}</span>
                        <span className="text-ink-muted">
                          PM2.5 {active.pm25 != null ? `${Math.round(active.pm25)} µg/m³` : 'N/A'} ·{' '}
                          {active.who_pm25_ratio != null ? `${active.who_pm25_ratio}× WHO` : 'WHO N/A'}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-ink-muted leading-snug">
                        {ROAD_READINESS_HONESTY_NOTE}
                      </p>

                      <Link
                        to="/advisor"
                        className="w-full inline-flex items-center justify-center px-md py-xs bg-primary text-on-primary rounded-sm font-label text-label-xs hover:opacity-90 transition-opacity duration-150"
                      >
                        Open Road Advisor →
                      </Link>
                    </motion.div>
                  </AnimatePresence>
                )}
              </aside>

              {/* Bottom-Left Dark Mono Legend Strip */}
              <div className="absolute bottom-lg left-lg z-10 bg-[#14181D]/95 border border-[#242B33] px-md py-xs">
                <p className="font-mono text-mono-sm tabular-nums text-[#F1F5F9]">
                  Solid: LIVE monitor · Dashed: CAMS ~45 km · Hex bins ≠ street sensors
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. SECTION "01 · WHY UBER H3?" */}
        <WhyH3Section />

        {/* 4. SECTION "02 · SERVERLESS AWS ARCHITECTURE" */}
        <ArchitectureSection onNotify={onNotify} />

        {/* 5. SECTION "03 · CORE FEATURES" */}
        <CoreFeaturesSection />

        {/* 6. SECTION "04 · ENGINEERING STRIP & CTA" */}
        <section id="proof" aria-label="Engineering proof and calls to action" className="px-xl py-2xl bg-canvas border-b border-outline flex flex-col gap-xl">
          <div className="grid grid-cols-2 md:grid-cols-5 border border-outline bg-surface divide-y md:divide-y-0 md:divide-x divide-outline font-mono text-mono-sm tabular-nums">
            <div className="p-lg flex flex-col gap-xs">
              <AnimatedCount target={6} />
              <span className="text-ink-muted">Microservices</span>
            </div>
            <div className="p-lg flex flex-col gap-xs">
              <AnimatedCount target={12} />
              <span className="text-ink-muted">Delhi Road Corridors (SIMULATED_CURATED)</span>
            </div>
            <div className="p-lg flex flex-col gap-xs">
              <AnimatedCount target={7} />
              <span className="text-ink-muted">Quarantine Codes</span>
            </div>
            <div className="p-lg flex flex-col gap-xs">
              <AnimatedCount target={3} />
              <span className="text-ink-muted">Preset Athena Queries</span>
            </div>
            <div className="p-lg flex flex-col gap-xs">
              <AnimatedCount target={22} suffix="/22" />
              <span className="text-ink-muted">Local Tests</span>
            </div>
          </div>

          <div className="bg-surface border border-outline p-xl flex flex-col gap-lg">
            <div className="flex flex-wrap items-center justify-between gap-lg">
              <p className="font-headline text-headline-md text-on-surface">
                Check live Delhi road readiness, explore any city worldwide, or test the replay pipeline.
              </p>
              <div className="flex flex-wrap items-center gap-md">
                <Link
                  to="/advisor"
                  className="inline-flex items-center justify-center px-lg py-sm bg-primary text-on-primary rounded-sm border border-primary font-label text-label-xs transition-all duration-150 hover:opacity-90"
                >
                  Enter Road Advisor →
                </Link>
                <Link
                  to="/explore"
                  className="inline-flex items-center justify-center px-lg py-sm bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs transition-colors duration-150 hover:bg-surface-subtle"
                >
                  Explore Any City
                </Link>
                <Link
                  to="/map"
                  className="inline-flex items-center justify-center px-lg py-sm bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs transition-colors duration-150 hover:bg-surface-subtle"
                >
                  Open Map &amp; Graph
                </Link>
                <Link
                  to="/pipeline"
                  className="inline-flex items-center justify-center px-lg py-sm bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs transition-colors duration-150 hover:bg-surface-subtle"
                >
                  Open Pipeline Control
                </Link>
              </div>
            </div>

            <div className="pt-lg border-t border-outline">
              <CityLookupBox compact onSelectCity={handleCitySelect} />
            </div>
          </div>
        </section>
      </main>

      {/* 7. MINIMAL FOOTER */}
      <footer className="min-h-[48px] bg-surface px-xl py-md flex items-center">
        <p className="font-mono text-mono-sm tabular-nums text-ink-muted">
          Decision-support prototype — not medical, traffic-safety, or live navigation advice. Live AQI: OpenAQ v3 · Model AQ &amp; Visibility: Open-Meteo.com (CC BY 4.0) &amp; Copernicus CAMS · Corridors: SIMULATED_CURATED.
        </p>
      </footer>
    </div>
  );
}
