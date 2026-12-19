import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AreaSearchInput from '../components/AreaSearchInput';
import HexMapCanvas, { type BasemapMode } from '../components/HexMapCanvas';
import { fetchGrounds } from '../api/client';
import { CPCB_BAND_STYLE, CONFIDENCE_BADGE_GLYPH } from '../data/fallbackData';
import type { GroundAssessment, Persona } from '../types/hexair';

interface LandingPageProps {
  persona: Persona;
  selectedGroundId: string;
  onSelectGround: (groundId: string) => void;
  onOfflineChange: (offline: boolean) => void;
}

const ARCH_STEPS = [
  { step: '1. FETCHER', sub: 'OpenAQ v3 + Open-Meteo' },
  { step: '2. SQS + DLQ', sub: 'maxReceiveCount = 3' },
  { step: '3. INGESTER', sub: 'Bronze + Quarantine S3' },
  { step: '4. CLEANER', sub: 'Silver Parquet + H3 v4' },
  { step: '5. SCORER', sub: '3D Pareto + Gold Parquet' },
  { step: '6. PUBLISHER', sub: 'DynamoDB + Athena SQL' },
];

export default function LandingPage({
  persona,
  selectedGroundId,
  onSelectGround,
  onOfflineChange,
}: LandingPageProps) {
  const [grounds, setGrounds] = useState<GroundAssessment[]>([]);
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

  const active = grounds.find((g) => g.ground_id === selectedGroundId) || grounds[0];
  const bandMeta = CPCB_BAND_STYLE[active?.exposure_band || 'INSUFFICIENT_DATA'] || CPCB_BAND_STYLE.INSUFFICIENT_DATA;
  const confGlyph = CONFIDENCE_BADGE_GLYPH[active?.confidence_tier || 'INSUFFICIENT_DATA'] || CONFIDENCE_BADGE_GLYPH.INSUFFICIENT_DATA;

  return (
    <main className="flex-1 flex flex-col bg-surface animate-fade-in-up">
      {/* Interactive 3D H3 Map Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 border-b border-outline">
        <div className="lg:col-span-8 relative bg-map-canvas h-[480px] lg:h-[580px] lg:border-r lg:border-outline overflow-hidden">
          <HexMapCanvas
            grounds={grounds}
            selectedGroundId={selectedGroundId}
            onSelectGround={onSelectGround}
            basemapMode={basemapMode}
            showRes8
            showRes7={showRes7}
            showCamsRect={showCamsRect}
            showRes4={showRes4}
            showEdges={false}
            pitch={46}
            zoom={11.1}
          />

          {/* Top-left Resolution Honesty Controls */}
          <div className="absolute top-lg left-lg z-10 bg-surface/95 backdrop-blur-xs border border-outline p-md flex flex-col gap-xs shadow-sm">
            <div className="flex items-center justify-between gap-md">
              <span className="font-label text-label-xs uppercase text-ink-muted">
                RESOLUTION HONESTY
              </span>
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
              <span>CAMS 0.4°×0.4° Rect Grid (~45 km)</span>
            </label>
            <label className="inline-flex items-center gap-sm font-mono text-mono-sm text-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={showRes4}
                onChange={(e) => setShowRes4(e.target.checked)}
                className="border-outline text-primary"
              />
              <span>H3 Res 4 Scale Reference Only</span>
            </label>
          </div>

          <div className="absolute bottom-lg left-lg z-10 bg-[#14181D]/95 border border-[#242B33] px-md py-xs">
            <p className="font-mono text-mono-sm text-[#F1F5F9]">
              Click any 3D hex cell · Solid bright edge = LIVE OpenAQ monitor · Muted cell = MODEL_ESTIMATE (~45 km grid)
            </p>
          </div>
        </div>

        {/* Right Preview Card */}
        <aside className="lg:col-span-4 p-xl flex flex-col justify-between gap-lg bg-hero-gradient">
          <div className="flex flex-col gap-lg">
            <div className="flex flex-col gap-xs">
              <span className="font-label text-label-xs uppercase text-ink-muted">
                WINTER GROUND ADVISOR · DELHI NCR
              </span>
              <h1 className="font-display text-display-lg text-on-surface tracking-tight">
                HexAir
              </h1>
              <p className="font-body text-body-md text-ink-muted">
                AWS-native serverless microservices, H3 geospatial lakehouse, and rule-based outdoor advisor separating air-quality severity from sensor confidence.
              </p>
            </div>

            {grounds.length > 0 && (
              <div className="flex flex-col gap-xs">
                <span className="font-label text-label-xs uppercase text-ink-muted">
                  ENTER OR SELECT AREA / GROUND
                </span>
                <AreaSearchInput
                  grounds={grounds}
                  selectedGroundId={selectedGroundId}
                  onSelectGround={onSelectGround}
                />
              </div>
            )}

            {active && (
              <div className="border border-outline bg-surface p-lg flex flex-col gap-md transition-all duration-200 hover:border-primary/60">
                <div className="flex items-baseline justify-between gap-sm">
                  <span className="font-title text-title-sm text-on-surface">{active.name}</span>
                  <span className="font-mono text-mono-sm text-ink-muted">{active.provenance}</span>
                </div>

                <div className="grid grid-cols-2 gap-sm">
                  <div className={`border border-outline border-l-4 ${bandMeta.borderLeftClass} bg-canvas p-sm flex flex-col gap-xs`}>
                    <span className="font-mono text-mono-sm text-ink-muted">EXPOSURE BAND</span>
                    <span className={`font-label text-label-xs ${bandMeta.textClass}`}>{bandMeta.label}</span>
                  </div>
                  <div className="border border-outline bg-canvas p-sm flex flex-col gap-xs">
                    <span className="font-mono text-mono-sm text-ink-muted">CONFIDENCE</span>
                    <span className="font-mono text-mono-sm text-on-surface">{confGlyph}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-xs font-mono text-mono-sm text-ink-muted tabular-nums">
                  <span>METRIC BASIS: {active.metric_basis}</span>
                  <span>
                    VERDICT ({persona.toUpperCase()}): <strong className="text-on-surface">{active.verdict}</strong>
                  </span>
                  <span>
                    FRESHNESS:{' '}
                    {active.last_updated_age_min != null ? `${active.last_updated_age_min} min ago` : 'N/A'} ·{' '}
                    {active.nearest_station_km != null ? `${active.nearest_station_km} km` : 'Grid fallback'}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-sm">
            <Link
              to="/advisor"
              className="w-full inline-flex items-center justify-center px-lg py-md bg-gradient-to-r from-[#111315] to-[#263240] text-white rounded-sm border border-primary font-label text-label-xs hover:opacity-95 transition-all duration-150 hover:-translate-y-0.5"
            >
              Enter App →
            </Link>
            <div className="grid grid-cols-2 gap-sm">
              <Link
                to="/map"
                className="inline-flex items-center justify-center px-md py-sm bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs hover:bg-surface-subtle transition-colors duration-150"
              >
                Open Map &amp; Graph
              </Link>
              <Link
                to="/pipeline"
                className="inline-flex items-center justify-center px-md py-sm bg-surface text-on-surface rounded-sm border border-outline font-label text-label-xs hover:bg-surface-subtle transition-colors duration-150"
              >
                Inspect Pipeline
              </Link>
            </div>
          </div>
        </aside>
      </section>

      {/* AWS Microservices Flow Strip */}
      <section aria-label="AWS architecture flow" className="bg-pipeline-gradient border-b border-outline px-xl py-lg">
        <div className="flex flex-col gap-sm">
          <span className="font-label text-label-xs uppercase text-ink-muted">
            AWS SERVERLESS MEDALLION ARCHITECTURE (SAM · ap-south-1)
          </span>
          <div className="flex flex-col lg:flex-row lg:items-stretch gap-sm">
            {ARCH_STEPS.map((item, idx) => (
              <div key={item.step} className="contents">
                <div className="flex-1 bg-surface border border-outline p-md flex flex-col justify-between gap-xs transition-transform duration-150 hover:-translate-y-0.5">
                  <span className="font-label text-label-xs uppercase text-on-surface">{item.step}</span>
                  <span className="font-mono text-mono-sm text-ink-muted">{item.sub}</span>
                </div>
                {idx < ARCH_STEPS.length - 1 && (
                  <div className="hidden lg:flex items-center justify-center text-ink-muted font-mono text-mono-md shrink-0 animate-flow-arrow" aria-hidden="true">
                    →
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Three One-Line Rationale Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 bg-surface">
        <div className="p-xl md:border-r border-b md:border-b-0 border-outline flex flex-col gap-xs hover:bg-canvas/50 transition-colors duration-150">
          <h2 className="font-title text-title-sm text-on-surface">Why H3</h2>
          <p className="font-body text-body-md text-ink-muted">
            Uniform Res 7/8 hexagonal bins group nearby stations without implying false neighborhood precision inside ~45 km CAMS grids.
          </p>
        </div>
        <div className="p-xl md:border-r border-b md:border-b-0 border-outline flex flex-col gap-xs hover:bg-canvas/50 transition-colors duration-150">
          <h2 className="font-title text-title-sm text-on-surface">Why Medallion</h2>
          <p className="font-body text-body-md text-ink-muted">
            Immutable Bronze + Quarantine JSONL enables idempotent parser replay into partitioned Silver/Gold Parquet &amp; Athena SQL.
          </p>
        </div>
        <div className="p-xl flex flex-col gap-xs hover:bg-canvas/50 transition-colors duration-150">
          <h2 className="font-title text-title-sm text-on-surface">Why Not Just AQI</h2>
          <p className="font-body text-body-md text-ink-muted">
            Decouples sensor freshness from pollution severity and pairs CPCB/WHO gaps with wind, fog, 2h cricket peaks, and elder seating checks.
          </p>
        </div>
      </section>
    </main>
  );
}
