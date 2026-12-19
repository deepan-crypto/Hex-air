import { useRef, useState } from 'react';
import { AnimatePresence, motion, useScroll, useTransform } from 'motion/react';
import { SCALE_LADDER_RATIONALE, WHY_H3_RATIONALE } from '../../data/rationaleData';

type GridKind = 'triangle' | 'square' | 'hexagon';
type ScaleId = (typeof SCALE_LADDER_RATIONALE)[number]['id'];

// Complete centered triangular tessellation patch (center + 12 edge/vertex neighbors) inside 140x104
const TRI_NEIGHBORS: { pts: string; cx: number; cy: number; tier: 1 | 2 | 3 }[] = [
  // 3 edge-sharing neighbors (distance tier 1)
  { pts: '57,63.5 83,63.5 70,86', cx: 70, cy: 71, tier: 1 },
  { pts: '70,41 57,63.5 44,41', cx: 57, cy: 48.5, tier: 1 },
  { pts: '70,41 83,63.5 96,41', cx: 83, cy: 48.5, tier: 1 },
  // 3 vertex-adjacent inverted/upright neighbors (tier 2)
  { pts: '57,63.5 70,86 44,86', cx: 57, cy: 78.5, tier: 2 },
  { pts: '83,63.5 70,86 96,86', cx: 83, cy: 78.5, tier: 2 },
  { pts: '70,41 44,41 57,18.5', cx: 57, cy: 33.5, tier: 2 },
  { pts: '70,41 96,41 83,18.5', cx: 83, cy: 33.5, tier: 2 },
  { pts: '44,41 57,63.5 31,63.5', cx: 44, cy: 56, tier: 2 },
  { pts: '96,41 83,63.5 109,63.5', cx: 96, cy: 56, tier: 2 },
  // 3 opposite-apex vertex neighbors (tier 3)
  { pts: '70,41 57,18.5 83,18.5', cx: 70, cy: 26, tier: 3 },
  { pts: '57,63.5 31,63.5 44,86', cx: 44, cy: 71, tier: 3 },
  { pts: '83,63.5 109,63.5 96,86', cx: 96, cy: 71, tier: 3 },
];

// Complete 3x3 square grid (8 neighbors) centered inside 140x104
const SQUARE_NEIGHBORS: { x: number; y: number; cx: number; cy: number; diag: boolean }[] = [
  { x: 34, y: 16, cx: 46, cy: 28, diag: true },
  { x: 58, y: 16, cx: 70, cy: 28, diag: false },
  { x: 82, y: 16, cx: 94, cy: 28, diag: true },
  { x: 34, y: 40, cx: 46, cy: 52, diag: false },
  { x: 82, y: 40, cx: 94, cy: 52, diag: false },
  { x: 34, y: 64, cx: 46, cy: 76, diag: true },
  { x: 58, y: 64, cx: 70, cy: 76, diag: false },
  { x: 82, y: 64, cx: 94, cy: 76, diag: true },
];

// Complete 1+6 hex ring-1 neighbors centered inside 140x104
const HEX_NEIGHBORS: [number, number][] = [
  [70, 26],
  [92.5, 39],
  [92.5, 65],
  [70, 78],
  [47.5, 65],
  [47.5, 39],
];

export default function WhyH3Section() {
  const [activeGrid, setActiveGrid] = useState<GridKind>('hexagon');
  const [activeScaleId, setActiveScaleId] = useState<ScaleId>('cams');
  const scaleRef = useRef<HTMLDivElement | null>(null);

  const { scrollYProgress } = useScroll({
    target: scaleRef,
    offset: ['start 0.92', 'center 0.55'],
  });
  const barProgress = useTransform(scrollYProgress, [0, 1], [0.25, 1]);

  const activeRationale = WHY_H3_RATIONALE[activeGrid];
  const activeScale =
    SCALE_LADDER_RATIONALE.find((s) => s.id === activeScaleId) || SCALE_LADDER_RATIONALE[2];

  const maxLogArea = Math.log10(1770 + 1);

  return (
    <section
      id="why-h3"
      aria-label="Why Uber H3"
      className="px-xl py-2xl bg-surface border-b border-outline flex flex-col gap-xl"
    >
      <div className="flex flex-wrap items-baseline justify-between border-b border-outline pb-md gap-sm">
        <h2 className="font-headline text-headline-md text-on-surface">
          01 · Why Uber H3?
        </h2>
        <span className="font-mono text-mono-sm text-ink-muted">
          CLICK ANY GRID TILE OR SCALE ROW TO INSPECT RATIONALE
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-xl items-start">
        {/* Left: Interactive 3-Tile Switcher + Rationale Drawer */}
        <div className="lg:col-span-6 flex flex-col gap-md">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-md">
            {/* TRIANGLE TILE */}
            <button
              type="button"
              onClick={() => setActiveGrid('triangle')}
              onMouseEnter={() => setActiveGrid('triangle')}
              className={`text-left p-md flex flex-col justify-between gap-sm cursor-pointer transition-all duration-150 ${
                activeGrid === 'triangle'
                  ? 'bg-[#FFFFFF] border-2 border-[#111315]'
                  : 'bg-[#FFFFFF] border border-[#D8DCE0] hover:border-[#111315]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-mono-sm text-ink-muted">12 NEIGHBORS</span>
                {activeGrid === 'triangle' && (
                  <span className="font-mono text-mono-sm bg-[#111315] text-[#FFFFFF] px-xs">
                    ● ACTIVE
                  </span>
                )}
              </div>
              <svg viewBox="0 0 140 104" className="w-full h-28" aria-hidden="true">
                {TRI_NEIGHBORS.map((n, idx) => (
                  <g key={idx}>
                    <polygon
                      points={n.pts}
                      fill={
                        activeGrid === 'triangle'
                          ? n.tier === 1
                            ? 'rgba(142, 47, 59, 0.14)'
                            : n.tier === 2
                              ? 'rgba(196, 83, 45, 0.10)'
                              : 'rgba(184, 122, 20, 0.10)'
                          : 'none'
                      }
                      stroke="#94A3B8"
                      strokeWidth="1"
                    />
                    {activeGrid === 'triangle' && (idx === 0 || idx === 3 || idx === 9) && (
                      <motion.line
                        key={`tri-ray-${idx}`}
                        x1="70"
                        y1="56"
                        x2={n.cx}
                        y2={n.cy}
                        stroke={n.tier === 1 ? '#111315' : n.tier === 2 ? '#C4532D' : '#8E2F3B'}
                        strokeWidth="1.5"
                        strokeDasharray={n.tier === 1 ? undefined : '3 2'}
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.35, delay: idx * 0.03 }}
                      />
                    )}
                  </g>
                ))}
                <polygon
                  points="70,41 57,63.5 83,63.5"
                  fill="rgba(17, 19, 21, 0.10)"
                  stroke="#111315"
                  strokeWidth="1.75"
                />
                <circle cx="70" cy="56" r="3" fill="#111315" />
              </svg>
              <div className="flex flex-col gap-xs">
                <span className="font-title text-title-sm text-on-surface">Triangle Grid</span>
                <span className="font-mono text-mono-sm text-cpcb-very-poor">
                  3 distinct distances
                </span>
              </div>
            </button>

            {/* SQUARE TILE */}
            <button
              type="button"
              onClick={() => setActiveGrid('square')}
              onMouseEnter={() => setActiveGrid('square')}
              className={`text-left p-md flex flex-col justify-between gap-sm cursor-pointer transition-all duration-150 ${
                activeGrid === 'square'
                  ? 'bg-[#FFFFFF] border-2 border-[#111315]'
                  : 'bg-[#FFFFFF] border border-[#D8DCE0] hover:border-[#111315]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-mono-sm text-ink-muted">8 NEIGHBORS</span>
                {activeGrid === 'square' && (
                  <span className="font-mono text-mono-sm bg-[#111315] text-[#FFFFFF] px-xs">
                    ● ACTIVE
                  </span>
                )}
              </div>
              <svg viewBox="0 0 140 104" className="w-full h-28" aria-hidden="true">
                {SQUARE_NEIGHBORS.map((sq, idx) => (
                  <g key={idx}>
                    <rect
                      x={sq.x}
                      y={sq.y}
                      width="24"
                      height="24"
                      fill={
                        activeGrid === 'square'
                          ? sq.diag
                            ? 'rgba(184, 122, 20, 0.12)'
                            : 'rgba(17, 19, 21, 0.06)'
                          : 'none'
                      }
                      stroke="#94A3B8"
                      strokeWidth="1"
                    />
                    {activeGrid === 'square' && (idx === 1 || idx === 2 || idx === 4) && (
                      <motion.line
                        key={`sq-ray-${idx}`}
                        x1="70"
                        y1="52"
                        x2={sq.cx}
                        y2={sq.cy}
                        stroke={sq.diag ? '#B87A14' : '#111315'}
                        strokeWidth="1.5"
                        strokeDasharray={sq.diag ? '3 2' : undefined}
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.35, delay: idx * 0.04 }}
                      />
                    )}
                  </g>
                ))}
                <rect
                  x="58"
                  y="40"
                  width="24"
                  height="24"
                  fill="rgba(17, 19, 21, 0.10)"
                  stroke="#111315"
                  strokeWidth="1.75"
                />
                <circle cx="70" cy="52" r="3" fill="#111315" />
              </svg>
              <div className="flex flex-col gap-xs">
                <span className="font-title text-title-sm text-on-surface">Square Grid</span>
                <span className="font-mono text-mono-sm text-cpcb-moderate">
                  2 distances (1.0× / 1.41×)
                </span>
              </div>
            </button>

            {/* HEXAGON TILE */}
            <button
              type="button"
              onClick={() => setActiveGrid('hexagon')}
              onMouseEnter={() => setActiveGrid('hexagon')}
              className={`text-left p-md flex flex-col justify-between gap-sm cursor-pointer transition-all duration-150 ${
                activeGrid === 'hexagon'
                  ? 'bg-[#FFFFFF] border-2 border-[#111315]'
                  : 'bg-[#FFFFFF] border border-[#D8DCE0] hover:border-[#111315]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-mono-sm text-ink-muted">6 NEIGHBORS</span>
                {activeGrid === 'hexagon' && (
                  <span className="font-mono text-mono-sm bg-[#111315] text-[#FFFFFF] px-xs">
                    ● USED
                  </span>
                )}
              </div>
              <svg viewBox="0 0 140 104" className="w-full h-28" aria-hidden="true">
                {HEX_NEIGHBORS.map(([cx, cy], i) => (
                  <g key={i}>
                    <polygon
                      points={`${cx},${cy - 13} ${cx + 11.25},${cy - 6.5} ${cx + 11.25},${cy + 6.5} ${cx},${cy + 13} ${cx - 11.25},${cy + 6.5} ${cx - 11.25},${cy - 6.5}`}
                      fill={activeGrid === 'hexagon' ? 'rgba(31, 122, 90, 0.12)' : 'none'}
                      stroke="#94A3B8"
                      strokeWidth="1"
                    />
                    {activeGrid === 'hexagon' && (
                      <motion.line
                        key={`hex-ray-${i}`}
                        x1="70"
                        y1="52"
                        x2={cx}
                        y2={cy}
                        stroke="#1F7A5A"
                        strokeWidth="1.5"
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 0.32, delay: i * 0.04 }}
                      />
                    )}
                  </g>
                ))}
                <polygon
                  points="70,39 81.25,45.5 81.25,58.5 70,65 58.75,58.5 58.75,45.5"
                  fill="rgba(31, 122, 90, 0.18)"
                  stroke="#111315"
                  strokeWidth="1.75"
                />
                <circle cx="70" cy="52" r="3.2" fill="#111315" />
              </svg>
              <div className="flex flex-col gap-xs">
                <span className="font-title text-title-sm text-on-surface">Hexagon Grid</span>
                <span className="font-mono text-mono-sm text-cpcb-good">
                  1 equal distance (6×)
                </span>
              </div>
            </button>
          </div>

          {/* Click-to-Explain "Why we used this" panel */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeGrid}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="border-2 border-[#111315] bg-canvas p-md flex flex-col gap-xs"
            >
              <div className="flex items-center justify-between gap-sm">
                <span className="font-label text-label-xs uppercase text-on-surface">
                  WHY WE USED THIS · {activeRationale.title}
                </span>
              </div>
              <p className="font-body text-body-md text-on-surface">{activeRationale.summary}</p>
              <ul className="flex flex-col gap-xs font-mono text-mono-sm text-ink-muted">
                {activeRationale.points.map((pt) => (
                  <li key={pt}>· {pt}</li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Right: Clickable Scale Ladder (Log Scale, CAMS < H3 Res 4) */}
        <div ref={scaleRef} className="lg:col-span-6 flex flex-col gap-md">
          <div className="border border-outline bg-canvas p-lg flex flex-col gap-sm">
            <div className="flex items-baseline justify-between gap-sm">
              <span className="font-label text-label-xs uppercase text-ink-muted">
                SCALE LADDER (LOG SCALE · CLICK ROW TO INSPECT)
              </span>
              <span className="font-mono text-mono-sm text-ink-muted">log₁₀(km² + 1)</span>
            </div>

            <div className="flex flex-col divide-y divide-outline bg-surface border border-outline">
              {SCALE_LADDER_RATIONALE.map((item) => {
                const isSelected = activeScaleId === item.id;
                const pct = Math.max(
                  6,
                  Math.round((Math.log10(item.areaKm2 + 1) / maxLogArea) * 1000) / 10,
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveScaleId(item.id)}
                    className={`w-full text-left px-md py-sm flex flex-col gap-xs cursor-pointer transition-colors duration-100 ${
                      isSelected
                        ? 'bg-[#F0F1EE] outline-2 -outline-offset-2 outline-[#111315]'
                        : 'hover:bg-canvas'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-md">
                      <span className="font-mono text-mono-sm text-on-surface font-semibold">
                        {isSelected ? '● ' : ''}
                        {item.label}
                      </span>
                      <span
                        className={`font-mono text-mono-sm ${
                          item.highlight ? 'text-cpcb-very-poor font-semibold' : 'text-ink-muted'
                        }`}
                      >
                        {item.note}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-canvas overflow-hidden">
                      <motion.div
                        className={`h-full origin-left ${item.barColor}`}
                        style={{
                          scaleX: barProgress,
                          width: `${pct}%`,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scale Row Rationale Drawer */}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeScale.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="border border-outline bg-canvas p-md flex flex-col gap-xs"
            >
              <span className="font-label text-label-xs uppercase text-ink-muted">
                WHY THIS SCALE · {activeScale.label}
              </span>
              <p className="font-body text-body-md text-on-surface">{activeScale.why}</p>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
