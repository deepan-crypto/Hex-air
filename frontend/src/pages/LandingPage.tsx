import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AreaSearchInput from '../components/AreaSearchInput';
import HexMapCanvas, { type BasemapMode } from '../components/HexMapCanvas';
import { fetchGraph, fetchGrounds, fetchRecommend } from '../api/client';
import { CPCB_BAND_STYLE } from '../data/fallbackData';
import type { ConfidenceEdge, GroundAssessment, Persona, RankedCandidate } from '../types/hexair';

interface LandingPageProps {
  persona: Persona;
  onPersonaChange: (p: Persona) => void;
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  onOfflineChange: (offline: boolean) => void;
}

const ARCH_CELLS = [
  { name: 'fetcher', desc: 'Polls OpenAQ + Open-Meteo' },
  { name: 'ingester', desc: 'Validates & quarantines' },
  { name: 'cleaner', desc: 'Dedups to Silver Parquet' },
  { name: 'scorer', desc: 'H3 blend + Pareto rank' },
  { name: 'publisher', desc: 'Syncs Gold & DynamoDB' },
  { name: 'api', desc: 'Serves Advisor + Athena' },
];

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
}: LandingPageProps) {
  const [grounds, setGrounds] = useState<GroundAssessment[]>([]);
  const [edges, setEdges] = useState<ConfidenceEdge[]>([]);
  const [nextGround, setNextGround] = useState<RankedCandidate | null>(null);
  const [basemapMode, setBasemapMode] = useState<BasemapMode>('cyber_dark');
  const [showRes7, setShowRes7] = useState(true);
  const [showCamsRect, setShowCamsRect] = useState(true);
  const [showRes4, setShowRes4] = useState(false);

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
  const bandMeta = CPCB_BAND_STYLE[active?.exposure_band || 'INSUFFICIENT_DATA'] || CPCB_BAND_STYLE.INSUFFICIENT_DATA;
  const isElder = persona === 'elder';

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="min-h-screen flex flex-col max-w-[1440px] mx-auto bg-surface border-x border-outline">
      {/* Top 2px slate telemetry accent bar */}
      <div
        className="h-[2px] w-full bg-gradient-to-r from-[#0F172A] via-[#38BDF8] to-[#1F7A5A]"
        aria-hidden="true"
      />

      {/* 1. STICKY TOP BAR (56px min-height, white, 1px bottom border) */}
      <header className="sticky top-0 z-30 min-h-[56px] bg-surface/95 backdrop-blur-xs border-b border-outline px-xl flex flex-wrap items-center justify-between gap-lg">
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
            <span className="font-headline text-headline-md tracking-tight text-on-surface">HEXAIR</span>
          </button>
          <span className="inline-flex items-center gap-xs font-mono text-mono-sm tabular-nums text-ink-muted border border-outline px-xs py-xs bg-canvas">
            <span className="relative flex h-2 w-2">
              <span className="animate-beacon absolute inline-flex h-full w-full rounded-full bg-cpcb-good opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cpcb-good" />
            </span>
            AWS · ap-south-1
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
            className="inline-flex items-center justify-center px-md py-xs bg-gradient-to-r from-[#0F172A] to-[#1E3A5F] text-white rounded-sm border border-primary font-label text-label-xs hover:opacity-95 transition-all duration-150 hover:-translate-y-0.5"
          >
            Enter App →
          </Link>
        </div>
      </header>

      <main id="top" className="flex-1 flex flex-col">
        {/* 2. HERO SECTION (Fits interactive 3D map preview above fold at 1440x900) */}
        <section aria-label="Hero and interactive map preview" className="border-b border-outline animate-fade-in-up">
          {/* Top Split Header */}
          <div className="px-xl py-lg bg-hero-gradient border-b border-outline grid grid-cols-1 lg:grid-cols-12 gap-lg items-end">
            <div className="lg:col-span-8 flex flex-col gap-sm">
              <h1 className="font-display text-display-lg text-on-surface tracking-tight text-balance">
                Winter ground exposure, mapped with honest uncertainty.
              </h1>
              <p className="font-body text-title-sm text-ink-muted max-w-prose text-pretty">
                6 AWS Lambda microservices turning OpenAQ v3 &amp; CAMS ~45 km feeds into explainable outdoor guidance for older adults and cricket teams.
              </p>
            </div>

            <div className="lg:col-span-4 flex flex-col gap-sm lg:items-end">
              <div role="group" aria-label="Preview persona" className="inline-flex border border-outline rounded-sm overflow-hidden bg-surface">
                <button
                  id="hero-elder"
                  type="button"
                  aria-pressed={isElder}
                  onClick={() => onPersonaChange('elder')}
                  className={
                    isElder
                      ? 'px-md py-xs bg-primary text-on-primary font-label text-label-xs transition-colors duration-150 cursor-pointer'
                      : 'px-md py-xs bg-surface text-on-surface font-label text-label-xs hover:bg-surface-subtle transition-colors duration-150 cursor-pointer'
                  }
                >
                  Elder Walk
                </button>
                <button
                  id="hero-cricket"
                  type="button"
                  aria-pressed={!isElder}
                  onClick={() => onPersonaChange('cricket')}
                  className={
                    !isElder
                      ? 'px-md py-xs bg-primary text-on-primary border-l border-outline font-label text-label-xs transition-colors duration-150 cursor-pointer'
                      : 'px-md py-xs bg-surface text-on-surface border-l border-outline font-label text-label-xs hover:bg-surface-subtle transition-colors duration-150 cursor-pointer'
                  }
                >
                  Cricket Team
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-sm">
                <Link
                  to="/advisor"
                  className="inline-flex items-center justify-center px-md py-sm bg-gradient-to-r from-[#0F172A] to-[#1F7A5A] text-white rounded-sm border border-primary font-label text-label-xs transition-all duration-150 hover:opacity-95 hover:-translate-y-0.5"
                >
                  Enter App →
                </Link>
                <Link
                  to="/pipeline"
                  className="inline-flex items-center justify-center px-md py-sm bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs transition-colors duration-150 hover:bg-surface-subtle"
                >
                  View Live Pipeline
                </Link>
              </div>
            </div>
          </div>

          {/* Full-Width Framed Interactive 3D Map Viewport */}
          <div className="px-xl py-lg bg-canvas">
            <div className="relative h-[520px] bg-map-canvas border border-outline rounded-none overflow-hidden">
              <HexMapCanvas
                grounds={grounds}
                selectedGroundId={selectedGroundId}
                onSelectGround={onSelectGround}
                basemapMode={basemapMode}
                showRes8
                showRes7={showRes7}
                showCamsRect={showCamsRect}
                showRes4={showRes4}
                showEdges
                edges={edges}
                nextGround={nextGround}
                pitch={46}
                zoom={11.1}
              />

              {/* Top-left Map Controls */}
              <div className="absolute top-lg left-lg z-10 bg-surface/95 backdrop-blur-xs border border-outline p-md flex flex-col gap-xs shadow-sm">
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
                <label className="inline-flex items-center gap-sm font-mono text-mono-sm text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showRes7}
                    onChange={(e) => setShowRes7(e.target.checked)}
                    className="border-outline text-primary"
                  />
                  <span>H3 Res 7 City Mosaic</span>
                </label>
                <label className="inline-flex items-center gap-sm font-mono text-mono-sm text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCamsRect}
                    onChange={(e) => setShowCamsRect(e.target.checked)}
                    className="border-outline text-primary"
                  />
                  <span>CAMS 0.4°×0.4° Rect Grid</span>
                </label>
                <label className="inline-flex items-center gap-sm font-mono text-mono-sm text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showRes4}
                    onChange={(e) => setShowRes4(e.target.checked)}
                    className="border-outline text-primary"
                  />
                  <span>H3 Res 4 (scale ref only)</span>
                </label>
              </div>

              {/* Right-Edge Sharp White Floating Preview Panel with Area Search */}
              <aside
                aria-label="Clicked hex telemetry preview"
                className="absolute top-lg right-lg z-10 w-[356px] max-w-[calc(100%-32px)] bg-surface/98 backdrop-blur-xs border border-outline rounded-none p-lg flex flex-col gap-md shadow-md transition-all duration-200"
              >
                <AreaSearchInput
                  grounds={grounds}
                  selectedGroundId={selectedGroundId}
                  onSelectGround={onSelectGround}
                />

                {active && (
                  <>
                    <div className="flex flex-col gap-xs pb-sm border-b border-outline">
                      <div className="flex items-baseline justify-between gap-sm">
                        <h2 className="font-title text-title-sm text-on-surface">
                          {active.name} · Res 8
                        </h2>
                        <span className="font-mono text-mono-sm text-ink-muted">{active.provenance}</span>
                      </div>
                      <span className="font-mono text-mono-sm tabular-nums text-ink-muted">{active.h3_res8}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-sm">
                      <div className={`border border-outline border-l-4 ${bandMeta.borderLeftClass} bg-canvas px-sm py-xs flex flex-col gap-xs`}>
                        <span className="font-mono text-mono-sm text-ink-muted">EXPOSURE</span>
                        <span className={`font-label text-label-xs ${bandMeta.textClass}`}>{bandMeta.label}</span>
                      </div>
                      <div className="border border-outline bg-canvas px-sm py-xs flex flex-col gap-xs">
                        <span className="font-mono text-mono-sm text-ink-muted">CONFIDENCE</span>
                        <span className="font-label text-label-xs text-on-surface">{active.confidence_tier}</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-xs pt-xs border-t border-outline font-mono text-mono-sm tabular-nums">
                      <span className="text-on-surface">
                        {isElder ? 'Elder' : 'Cricket (2h peak)'}: <strong>{active.verdict}</strong>
                      </span>
                      <span className="text-ink-muted">
                        PM2.5 {active.pm25 != null ? `${Math.round(active.pm25)} µg/m³` : 'N/A'} ·{' '}
                        {active.who_pm25_ratio != null ? `${active.who_pm25_ratio}× WHO` : 'WHO N/A'}
                      </span>
                    </div>

                    <Link
                      to="/advisor"
                      className="w-full inline-flex items-center justify-center px-md py-xs bg-primary text-on-primary rounded-sm font-label text-label-xs hover:opacity-90 transition-opacity duration-150"
                    >
                      Inspect Full Advisor →
                    </Link>
                  </>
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
        <section id="why-h3" aria-label="Why Uber H3" className="px-xl py-2xl bg-surface border-b border-outline flex flex-col gap-xl">
          <div className="flex flex-wrap items-baseline justify-between border-b border-outline pb-md gap-sm">
            <h2 className="font-headline text-headline-md text-on-surface">
              01 · Why Uber H3?
            </h2>
            <span className="font-mono text-mono-sm text-ink-muted">SPATIAL INDEXING &amp; SCALE HONESTY</span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-xl items-stretch">
            {/* Left: 3 Geometric SVG Comparison Cards */}
            <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-md">
              <div className="bg-surface border border-outline p-md flex flex-col justify-between gap-md feature-card-hover">
                <svg viewBox="0 0 120 90" className="w-full h-24" aria-hidden="true">
                  <polygon points="60,12 95,74 25,74" fill="none" stroke="#5B636C" strokeWidth="1.25" />
                  <polygon points="60,12 25,74 5,32" fill="none" stroke="#CBD5E1" strokeWidth="1" />
                  <polygon points="60,12 95,74 115,32" fill="none" stroke="#CBD5E1" strokeWidth="1" />
                  <circle cx="60" cy="52" r="3" fill="#0F172A" />
                </svg>
                <div className="flex flex-col gap-xs">
                  <span className="font-title text-title-sm text-on-surface">Triangle Grid</span>
                  <span className="font-mono text-mono-sm text-ink-muted">12 neighbors · 3 distances</span>
                </div>
              </div>

              <div className="bg-surface border border-outline p-md flex flex-col justify-between gap-md feature-card-hover">
                <svg viewBox="0 0 120 90" className="w-full h-24" aria-hidden="true">
                  <rect x="40" y="25" width="40" height="40" fill="none" stroke="#5B636C" strokeWidth="1.25" />
                  <rect x="0" y="25" width="40" height="40" fill="none" stroke="#CBD5E1" strokeWidth="1" />
                  <rect x="80" y="25" width="40" height="40" fill="none" stroke="#CBD5E1" strokeWidth="1" />
                  <circle cx="60" cy="45" r="3" fill="#0F172A" />
                </svg>
                <div className="flex flex-col gap-xs">
                  <span className="font-title text-title-sm text-on-surface">Square Grid</span>
                  <span className="font-mono text-mono-sm text-ink-muted">8 neighbors · 2 distances</span>
                </div>
              </div>

              <div className="bg-hero-gradient border-2 border-primary p-md flex flex-col justify-between gap-md feature-card-hover">
                <svg viewBox="0 0 120 90" className="w-full h-24" aria-hidden="true">
                  <polygon
                    points="60,20 82,32 82,58 60,70 38,58 38,32"
                    fill="rgba(56, 189, 248, 0.14)"
                    stroke="#0F172A"
                    strokeWidth="1.75"
                    className="animate-hex-breath"
                  />
                  <polygon points="38,32 38,58 16,70 -6,58 -6,32 16,20" fill="none" stroke="#94A3B8" strokeWidth="1" />
                  <polygon points="104,20 126,32 126,58 104,70 82,58 82,32" fill="none" stroke="#94A3B8" strokeWidth="1" />
                  <circle cx="60" cy="45" r="3.5" fill="#0F172A" />
                </svg>
                <div className="flex flex-col gap-xs">
                  <span className="font-title text-title-sm text-on-surface">Hexagon Grid</span>
                  <span className="font-mono text-mono-sm text-on-surface">6 equidistant neighbors · smooth rings</span>
                </div>
              </div>
            </div>

            {/* Right: Clean Horizontal Scale Ladder */}
            <div className="lg:col-span-6 border border-outline bg-canvas p-lg flex flex-col justify-between gap-sm">
              <span className="font-label text-label-xs uppercase text-ink-muted">SCALE LADDER (AREA &amp; FOOTPRINT)</span>

              <div className="flex flex-col divide-y divide-outline bg-surface border border-outline">
                <div className="px-md py-sm flex items-center justify-between gap-md hover:bg-canvas transition-colors">
                  <span className="font-mono text-mono-sm text-on-surface">H3 Res 8 (~0.74 km²)</span>
                  <span className="font-mono text-mono-sm text-ink-muted">ground hex view</span>
                </div>
                <div className="px-md py-sm flex items-center justify-between gap-md hover:bg-canvas transition-colors">
                  <span className="font-mono text-mono-sm text-on-surface">H3 Res 7 (~5.16 km²)</span>
                  <span className="font-mono text-mono-sm text-ink-muted">local grouping</span>
                </div>
                <div className="px-md py-sm flex items-center justify-between gap-md hover:bg-canvas transition-colors">
                  <span className="font-mono text-mono-sm text-on-surface">H3 Res 4 (~1,770 km²)</span>
                  <span className="font-mono text-mono-sm text-ink-muted">scale illustration only</span>
                </div>
                <div className="px-md py-sm flex items-center justify-between gap-md bg-surface-subtle">
                  <span className="font-mono text-mono-sm text-on-surface">CAMS Grid (~44.5 × 39.1 km rect at 28.6°N)</span>
                  <span className="font-mono text-mono-sm text-cpcb-very-poor">NOT aligned with H3 Res 4</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. SECTION "02 · SERVERLESS AWS ARCHITECTURE" */}
        <section id="architecture" aria-label="Serverless AWS Architecture" className="px-xl py-2xl bg-pipeline-gradient border-b border-outline flex flex-col gap-lg">
          <div className="flex flex-wrap items-baseline justify-between gap-md">
            <h2 className="font-headline text-headline-md text-on-surface">
              02 · Serverless AWS Architecture
            </h2>
            <span className="font-mono text-mono-sm text-ink-muted">
              6 ISOLATED LAMBDA MICROSERVICES · NO SPARK · NO DATABRICKS · NO LLMS
            </span>
          </div>

          {/* Animated Step-Flow SVG Diagram */}
          <div className="bg-surface border border-outline p-lg overflow-x-auto">
            <svg viewBox="0 0 1340 190" className="w-full min-w-[1000px] h-auto block" role="img" aria-label="AWS Lambda Medallion pipeline diagram with S3 quarantine replay loop">
              <defs>
                <marker id="arr-dark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#0F172A" />
                </marker>
                <marker id="arr-crimson" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
                  <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#8E2F3B" />
                </marker>
              </defs>

              <rect x="8" y="28" width="115" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
              <text x="65" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">EventBridge (1h)</text>

              <line x1="123" y1="50" x2="148" y2="50" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />

              <rect x="152" y="28" width="98" height="44" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.5" />
              <text x="201" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">1. Fetcher</text>

              <line x1="250" y1="50" x2="275" y2="50" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />

              <rect x="279" y="28" width="90" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
              <text x="324" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">SQS + DLQ</text>

              <line x1="369" y1="50" x2="394" y2="50" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />

              <rect x="398" y="28" width="104" height="44" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.5" />
              <text x="450" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">2. Ingester</text>

              <line x1="502" y1="44" x2="536" y2="44" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />
              <rect x="540" y="22" width="92" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
              <text x="586" y="48" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">S3 bronze/</text>

              <line x1="632" y1="44" x2="656" y2="44" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />

              <rect x="660" y="14" width="248" height="60" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.5" />
              <text x="784" y="30" textAnchor="middle" fill="#475569" fontFamily="IBM Plex Mono, monospace" fontSize="10">STEP FUNCTIONS</text>
              <text x="784" y="52" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">3. Cleaner → 4. Scorer → 5. Pub</text>

              <line x1="908" y1="44" x2="932" y2="44" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />

              <rect x="936" y="22" width="124" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
              <text x="998" y="48" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">S3 silver/ &amp; gold/</text>

              <line x1="1060" y1="44" x2="1084" y2="44" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />

              <rect x="1088" y="22" width="118" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
              <text x="1147" y="48" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">DynamoDB + Athena</text>

              <line x1="1206" y1="44" x2="1228" y2="44" stroke="#0F172A" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-dark)" />

              <rect x="1232" y="22" width="98" height="44" fill="#0F172A" stroke="#0F172A" strokeWidth="1" />
              <text x="1281" y="48" textAnchor="middle" fill="#FFFFFF" fontFamily="IBM Plex Mono, monospace" fontSize="11">6. API → UI</text>

              {/* Bottom Lane: S3 quarantine + Animated Replay Loop */}
              <path d="M 450 72 L 450 132 L 536 132" fill="none" stroke="#8E2F3B" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-crimson)" />
              <rect x="540" y="110" width="230" height="44" fill="#FFFFFF" stroke="#8E2F3B" strokeWidth="1.5" />
              <text x="655" y="136" textAnchor="middle" fill="#8E2F3B" fontFamily="IBM Plex Mono, monospace" fontSize="11">S3 quarantine/reason=&lt;CODE&gt;/</text>

              <path d="M 770 132 L 845 132 L 845 78" fill="none" stroke="#8E2F3B" strokeWidth="1.5" className="animate-dash-flow" markerEnd="url(#arr-crimson)" />
              <text x="858" y="136" fill="#8E2F3B" fontFamily="IBM Plex Mono, monospace" fontSize="11">Replay + Coercion ("82ug" → 82.0)</text>
            </svg>
          </div>

          {/* Compact 6-Cell Hairline Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 border border-outline bg-surface divide-y sm:divide-y-0 sm:divide-x divide-outline font-mono text-mono-sm">
            {ARCH_CELLS.map((cell) => (
              <div key={cell.name} className="p-md flex flex-col gap-xs feature-card-hover">
                <span className="text-on-surface font-semibold">{cell.name}</span>
                <span className="text-ink-muted">{cell.desc}</span>
              </div>
            ))}
          </div>
        </section>

        {/* 5. SECTION "03 · CORE FEATURES" */}
        <section id="features" aria-label="Core Features" className="px-xl py-2xl bg-surface border-b border-outline flex flex-col gap-xl">
          <div className="flex flex-wrap items-baseline justify-between border-b border-outline pb-md gap-sm">
            <h2 className="font-headline text-headline-md text-on-surface">
              03 · Core Features
            </h2>
            <span className="font-mono text-mono-sm text-ink-muted">DETERMINISTIC RULES &amp; TRANSPARENT PROVENANCE</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border border-outline bg-surface">
            <div className="p-xl border-b border-outline md:border-r flex flex-col justify-between gap-md feature-card-hover">
              <div className="flex flex-col gap-xs">
                <span className="font-mono text-mono-sm text-ink-muted">01 · DECOUPLED CONFIDENCE VS. EXPOSURE</span>
                <p className="font-body text-body-md text-on-surface">Reliable reading ≠ clean air.</p>
              </div>
              <div className="bg-canvas border border-outline p-md flex items-center justify-between gap-sm font-mono text-mono-sm">
                <span className="bg-primary text-on-primary px-sm py-xs">HIGH CONF</span>
                <span className="border-l-4 border-l-cpcb-severe bg-surface border border-outline px-sm py-xs text-on-surface">SEVERE</span>
              </div>
            </div>

            <div className="p-xl border-b border-outline lg:border-r flex flex-col justify-between gap-md feature-card-hover">
              <div className="flex flex-col gap-xs">
                <span className="font-mono text-mono-sm text-ink-muted">02 · HONEST METRIC BASIS</span>
                <p className="font-body text-body-md text-on-surface">Enforces CPCB completeness (≥3 pollutants, ≥16h).</p>
              </div>
              <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm text-on-surface">
                <span>CPCB_NAQI_STATION_BASED</span>
                <span>CPCB_BREAKPOINT_MODEL_ESTIMATE</span>
                <span className="text-cpcb-very-poor">HOURLY_PM25_PROXY · INSUFFICIENT_FOR_NAQI</span>
              </div>
            </div>

            <div className="p-xl border-b border-outline flex flex-col justify-between gap-md feature-card-hover">
              <div className="flex flex-col gap-xs">
                <span className="font-mono text-mono-sm text-ink-muted">03 · ELDER VS. CRICKET RULE ENGINE</span>
                <p className="font-body text-body-md text-on-surface">Zero arbitrary decimal weights.</p>
              </div>
              <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm">
                <span className="text-on-surface">Elder: max 3 km · seating · flat path</span>
                <span className="text-ink-muted">Cricket: max 10 km · 2h [t,t+1] peak · pitch/lights</span>
                <span className="text-on-surface pt-xs border-t border-outline">WHO_4X_GAP · LOW_VISIBILITY_FOG · RISING_3H_TREND</span>
              </div>
            </div>

            <div className="p-xl border-b lg:border-b-0 border-outline md:border-r flex flex-col justify-between gap-md feature-card-hover">
              <div className="flex flex-col gap-xs">
                <span className="font-mono text-mono-sm text-ink-muted">04 · QUARANTINE &amp; IDEMPOTENT REPLAY</span>
                <p className="font-body text-body-md text-on-surface">Malformed units isolate without crashing ingestion.</p>
              </div>
              <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm">
                <span className="text-on-surface">"82ug" → BAD_UNIT_FORMAT → 82.0</span>
                <span className="text-ink-muted">us_epa → UNSUPPORTED_AQI_SCALE</span>
                <span className="text-cpcb-good">0 duplicates on replay</span>
              </div>
            </div>

            <div className="p-xl border-b md:border-b-0 border-outline lg:border-r flex flex-col justify-between gap-md feature-card-hover">
              <div className="flex flex-col gap-xs">
                <span className="font-mono text-mono-sm text-ink-muted">05 · 3D PARETO RANKING (NO DIJKSTRA)</span>
                <p className="font-body text-body-md text-on-surface">7-key deterministic tie-break on straight_line_km.</p>
              </div>
              <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm">
                <span className="text-on-surface">1. Nehru Park · HIGH/MED CONF (kept)</span>
                <span className="text-ink-muted">2. Sanjay Van · LOW_CONFIDENCE_CANDIDATE</span>
              </div>
            </div>

            <div className="p-xl flex flex-col justify-between gap-md feature-card-hover">
              <div className="flex flex-col gap-xs">
                <span className="font-mono text-mono-sm text-ink-muted">06 · ALLOW-LISTED ATHENA SQL PROOF</span>
                <p className="font-body text-body-md text-on-surface">No free-form client SQL; preset Glue/Parquet queries.</p>
              </div>
              <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm">
                <span className="text-on-surface">quarantine_breakdown · freshness_lag_p95 · zone_exposure_rank</span>
                <span className="text-ink-muted">QueryExecutionId · bytes_scanned: 42.8 KB</span>
              </div>
            </div>
          </div>
        </section>

        {/* 6. SECTION "04 · ENGINEERING STRIP & CTA" */}
        <section id="proof" aria-label="Engineering proof and calls to action" className="px-xl py-2xl bg-canvas border-b border-outline flex flex-col gap-xl">
          <div className="grid grid-cols-2 md:grid-cols-5 border border-outline bg-surface divide-y md:divide-y-0 md:divide-x divide-outline font-mono text-mono-sm tabular-nums">
            <div className="p-lg flex flex-col gap-xs">
              <AnimatedCount target={6} />
              <span className="text-ink-muted">Microservices</span>
            </div>
            <div className="p-lg flex flex-col gap-xs">
              <AnimatedCount target={12} />
              <span className="text-ink-muted">Curated Grounds (SIMULATED_CURATED)</span>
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
              <AnimatedCount target={18} suffix="/18" />
              <span className="text-ink-muted">Local Tests</span>
            </div>
          </div>

          <div className="bg-hero-gradient border border-outline p-xl flex flex-wrap items-center justify-between gap-lg">
            <p className="font-headline text-headline-md text-on-surface">
              Inspect live exposure or test the replay pipeline.
            </p>
            <div className="flex flex-wrap items-center gap-md">
              <Link
                to="/advisor"
                className="inline-flex items-center justify-center px-lg py-sm bg-gradient-to-r from-[#0F172A] to-[#1F7A5A] text-white rounded-sm border border-primary font-label text-label-xs transition-all duration-150 hover:opacity-95 hover:-translate-y-0.5"
              >
                Enter Advisor →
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
        </section>
      </main>

      {/* 7. MINIMAL FOOTER */}
      <footer className="min-h-[48px] bg-surface px-xl py-md flex items-center">
        <p className="font-mono text-mono-sm tabular-nums text-ink-muted">
          Decision-support prototype — not medical advice. Live data: OpenAQ v3 · Model forecasts: Open-Meteo.com (CC BY 4.0) &amp; Copernicus CAMS · Grounds: SIMULATED_CURATED · Distances: straight-line km.
        </p>
      </footer>
    </div>
  );
}
