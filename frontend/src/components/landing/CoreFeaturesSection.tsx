import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { SqlQueryId } from '../../types/hexair';

const SQL_SNIPPETS: Record<SqlQueryId, { sql: string; meta: string }> = {
  quarantine_breakdown: {
    sql: 'SELECT reason, dt, COUNT(*) AS event_count FROM quarantine_events GROUP BY reason, dt ORDER BY event_count DESC;',
    meta: 'QueryExecutionId: a94f1c2e · bytes_scanned: 42.8 KB',
  },
  freshness_lag_p95: {
    sql: 'SELECT data_source_type, approx_percentile(lag_minutes, 0.95) AS p95_lag FROM silver_observations GROUP BY 1;',
    meta: 'QueryExecutionId: b71d4e08 · bytes_scanned: 118.4 KB',
  },
  zone_exposure_rank: {
    sql: "SELECT ground_id, exposure_band, confidence_tier, aqi FROM gold_assessments WHERE persona='elder' ORDER BY aqi ASC;",
    meta: 'QueryExecutionId: c48e9a11 · bytes_scanned: 19.2 KB',
  },
};

export default function CoreFeaturesSection() {
  const [confMode, setConfMode] = useState<'fresh' | 'cams'>('fresh');
  const [quarFixed, setQuarFixed] = useState(false);
  const [sqlTab, setSqlTab] = useState<SqlQueryId>('quarantine_breakdown');

  return (
    <section
      id="features"
      aria-label="Core Features"
      className="px-xl py-2xl bg-surface border-b border-outline flex flex-col gap-xl"
    >
      <div className="flex flex-wrap items-baseline justify-between border-b border-outline pb-md gap-sm">
        <h2 className="font-headline text-headline-md text-on-surface">
          03 · Core Features
        </h2>
        <span className="font-mono text-mono-sm text-ink-muted">
          INTERACTIVE MICRO-DEMOS · DETERMINISTIC RULES &amp; PROVENANCE
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border border-outline bg-surface">
        {/* 01 · DECOUPLED CONFIDENCE VS EXPOSURE */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.28, delay: 0 }}
          className="p-xl border-b border-outline md:border-r flex flex-col justify-between gap-md feature-card-hover"
        >
          <div className="flex flex-col gap-xs">
            <div className="flex items-center justify-between gap-sm">
              <span className="font-mono text-mono-sm text-ink-muted">01 · DECOUPLED CONFIDENCE</span>
              <div className="inline-flex border border-outline rounded-sm overflow-hidden font-mono text-mono-sm">
                <button
                  type="button"
                  onClick={() => setConfMode('fresh')}
                  className={`px-xs py-0.5 cursor-pointer ${confMode === 'fresh' ? 'bg-primary text-on-primary' : 'bg-surface text-ink-muted'}`}
                >
                  0.4 km
                </button>
                <button
                  type="button"
                  onClick={() => setConfMode('cams')}
                  className={`px-xs py-0.5 border-l border-outline cursor-pointer ${confMode === 'cams' ? 'bg-primary text-on-primary' : 'bg-surface text-ink-muted'}`}
                >
                  CAMS ~45km
                </button>
              </div>
            </div>
            <p className="font-body text-body-md text-on-surface">Reliable reading ≠ clean air.</p>
          </div>
          <div className="bg-canvas border border-outline p-md flex items-center justify-between gap-sm font-mono text-mono-sm">
            <AnimatePresence mode="wait">
              <motion.span
                key={confMode}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                className={`px-sm py-xs ${confMode === 'fresh' ? 'bg-primary text-on-primary' : 'bg-surface border border-outline text-ink-muted'}`}
              >
                {confMode === 'fresh' ? 'HIGH CONF' : 'LOW CONF'}
              </motion.span>
            </AnimatePresence>
            <span className="border-l-4 border-l-cpcb-severe bg-surface border border-outline px-sm py-xs text-on-surface">
              SEVERE (LOCKED)
            </span>
          </div>
        </motion.div>

        {/* 02 · HONEST METRIC BASIS */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.28, delay: 0.06 }}
          className="p-xl border-b border-outline lg:border-r flex flex-col justify-between gap-md feature-card-hover"
        >
          <div className="flex flex-col gap-xs">
            <span className="font-mono text-mono-sm text-ink-muted">02 · HONEST METRIC BASIS</span>
            <p className="font-body text-body-md text-on-surface">Enforces CPCB completeness (≥3 pollutants, ≥16h).</p>
          </div>
          <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm text-on-surface">
            <span>CPCB_NAQI_STATION_BASED</span>
            <span>CPCB_BREAKPOINT_MODEL_ESTIMATE</span>
            <span className="text-cpcb-very-poor">HOURLY_PM25_PROXY · INSUFFICIENT_FOR_NAQI</span>
          </div>
        </motion.div>

        {/* 03 · ELDER VS CRICKET RULE ENGINE */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.28, delay: 0.12 }}
          className="p-xl border-b border-outline flex flex-col justify-between gap-md feature-card-hover"
        >
          <div className="flex flex-col gap-xs">
            <span className="font-mono text-mono-sm text-ink-muted">03 · ELDER VS. CRICKET RULE ENGINE</span>
            <p className="font-body text-body-md text-on-surface">Zero arbitrary decimal weights.</p>
          </div>
          <div className="bg-canvas border border-outline p-md flex flex-col gap-xs font-mono text-mono-sm">
            <span className="text-on-surface">Elder: max 3 km · seating · flat path</span>
            <span className="text-ink-muted">Cricket: max 10 km · 2h [t,t+1] peak · pitch/lights</span>
            <span className="text-on-surface pt-xs border-t border-outline">WHO_4X_GAP · LOW_VISIBILITY_FOG · RISING_3H_TREND</span>
          </div>
        </motion.div>

        {/* 04 · QUARANTINE DIFF */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.28, delay: 0.18 }}
          className="p-xl border-b lg:border-b-0 border-outline md:border-r flex flex-col justify-between gap-md feature-card-hover"
        >
          <div className="flex flex-col gap-xs">
            <div className="flex items-center justify-between gap-sm">
              <span className="font-mono text-mono-sm text-ink-muted">04 · QUARANTINE DIFF</span>
              <button
                type="button"
                onClick={() => setQuarFixed((v) => !v)}
                className="px-xs py-0.5 bg-surface border border-outline rounded-sm font-mono text-mono-sm text-on-surface hover:bg-surface-subtle cursor-pointer"
              >
                {quarFixed ? 'Show Raw' : 'Coerce Replay'}
              </button>
            </div>
            <p className="font-body text-body-md text-on-surface">Malformed units isolate without crashing ingestion.</p>
          </div>
          <div className="bg-canvas border border-outline p-md font-mono text-mono-sm">
            <AnimatePresence mode="wait">
              {quarFixed ? (
                <motion.div
                  key="fixed"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                  className="flex flex-col gap-xs"
                >
                  <span className="text-cpcb-good font-semibold">"82ug" → 82.0 µg/m³ (unit_coerced: true)</span>
                  <span className="text-ink-muted">Silver deduped · 0 duplicates on replay</span>
                </motion.div>
              ) : (
                <motion.div
                  key="raw"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                  className="flex flex-col gap-xs"
                >
                  <span className="text-cpcb-very-poor">"82ug" → BAD_UNIT_FORMAT</span>
                  <span className="text-ink-muted">us_epa → UNSUPPORTED_AQI_SCALE</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>

        {/* 05 · 3D PARETO SCATTER */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.28, delay: 0.24 }}
          className="p-xl border-b md:border-b-0 border-outline lg:border-r flex flex-col justify-between gap-md feature-card-hover"
        >
          <div className="flex flex-col gap-xs">
            <span className="font-mono text-mono-sm text-ink-muted">05 · 3D PARETO SCATTER (NO DIJKSTRA)</span>
            <p className="font-body text-body-md text-on-surface">Confidence-guarded frontier over straight_line_km.</p>
          </div>
          <div className="bg-canvas border border-outline p-sm">
            <svg viewBox="0 0 260 92" className="w-full h-24 block" role="img" aria-label="3D Pareto frontier scatter plot">
              <line x1="28" y1="74" x2="245" y2="74" stroke="#94A3B8" strokeWidth="1" />
              <line x1="28" y1="10" x2="28" y2="74" stroke="#94A3B8" strokeWidth="1" />
              <text x="135" y="88" textAnchor="middle" fill="#5B636C" fontSize="9" fontFamily="IBM Plex Mono">straight_line_km →</text>
              <text x="12" y="45" textAnchor="middle" fill="#5B636C" fontSize="9" fontFamily="IBM Plex Mono" transform="rotate(-90 12 45)">Band</text>
              {/* Pareto Frontier line */}
              <polyline points="56,36 105,54 176,62" fill="none" stroke="#1F7A5A" strokeWidth="1.5" strokeDasharray="3 2" />
              {/* Frontier points (HIGH / MEDIUM) */}
              <circle cx="56" cy="36" r="4.5" fill="#1F7A5A" stroke="#0F172A" strokeWidth="1" />
              <circle cx="105" cy="54" r="4.5" fill="#1F7A5A" stroke="#0F172A" strokeWidth="1" />
              <circle cx="176" cy="62" r="4.5" fill="#B87A14" stroke="#0F172A" strokeWidth="1" />
              {/* Dominated point */}
              <circle cx="152" cy="28" r="3.5" fill="#94A3B8" />
              {/* Quarantined LOW_CONFIDENCE_CANDIDATE */}
              <circle cx="74" cy="64" r="4" fill="none" stroke="#8E2F3B" strokeWidth="1.5" strokeDasharray="2 1" />
              <text x="82" y="67" fill="#8E2F3B" fontSize="8" fontFamily="IBM Plex Mono">LOW_CONF</text>
            </svg>
          </div>
        </motion.div>

        {/* 06 · ATHENA PRESET SQL */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.28, delay: 0.3 }}
          className="p-xl flex flex-col justify-between gap-md feature-card-hover"
        >
          <div className="flex flex-col gap-xs">
            <span className="font-mono text-mono-sm text-ink-muted">06 · ALLOW-LISTED ATHENA SQL</span>
            <div className="inline-flex flex-wrap border border-outline rounded-sm overflow-hidden font-mono text-mono-sm">
              {(['quarantine_breakdown', 'freshness_lag_p95', 'zone_exposure_rank'] as SqlQueryId[]).map((id, i) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSqlTab(id)}
                  className={`px-xs py-0.5 cursor-pointer ${i > 0 ? 'border-l border-outline' : ''} ${
                    sqlTab === id ? 'bg-primary text-on-primary' : 'bg-surface text-ink-muted hover:text-on-surface'
                  }`}
                >
                  {id.split('_')[0]}
                </button>
              ))}
            </div>
          </div>
          <div className="bg-canvas border border-outline p-md font-mono text-mono-sm">
            <AnimatePresence mode="wait">
              <motion.div
                key={sqlTab}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14 }}
                className="flex flex-col gap-xs"
              >
                <span className="text-on-surface break-words">{SQL_SNIPPETS[sqlTab].sql}</span>
                <span className="text-ink-muted">{SQL_SNIPPETS[sqlTab].meta}</span>
              </motion.div>
            </AnimatePresence>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
