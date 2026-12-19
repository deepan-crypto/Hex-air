import { useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';

type GridKind = 'triangle' | 'square' | 'hexagon';

const SCALE_ITEMS = [
  {
    label: 'H3 Res 8 (~0.74 km²)',
    note: 'ground hex view',
    targetScale: 0.08,
    accent: 'bg-[#1F7A5A]',
    highlight: false,
  },
  {
    label: 'H3 Res 7 (~5.16 km²)',
    note: 'local grouping',
    targetScale: 0.22,
    accent: 'bg-[#B87A14]',
    highlight: false,
  },
  {
    label: 'H3 Res 4 (~1,770 km²)',
    note: 'scale_illustration_only',
    targetScale: 0.92,
    accent: 'bg-[#5B636C]',
    highlight: false,
  },
  {
    label: 'CAMS 0.4° × 0.4° (~44.5 × 39.1 km near Delhi)',
    note: 'NOT aligned with H3 Res 4',
    targetScale: 1.0,
    accent: 'bg-[#8E2F3B]',
    highlight: true,
  },
];

export default function WhyH3Section() {
  const [activeGrid, setActiveGrid] = useState<GridKind>('hexagon');
  const scaleRef = useRef<HTMLDivElement | null>(null);

  const { scrollYProgress } = useScroll({
    target: scaleRef,
    offset: ['start 0.92', 'center 0.55'],
  });
  const barProgress = useTransform(scrollYProgress, [0, 1], [0.15, 1]);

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
          INTERACTIVE NEIGHBOR GEOMETRY · SPATIAL SCALE HONESTY
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-xl items-stretch">
        {/* Interactive 3-Tile Geometric Neighbor Switcher */}
        <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-md">
          {/* TRIANGLE */}
          <button
            type="button"
            onMouseEnter={() => setActiveGrid('triangle')}
            onClick={() => setActiveGrid('triangle')}
            className={`text-left p-md flex flex-col justify-between gap-md cursor-pointer transition-all duration-150 ${
              activeGrid === 'triangle'
                ? 'bg-hero-gradient border-2 border-primary'
                : 'bg-surface border border-outline hover:bg-surface-subtle'
            }`}
          >
            <svg viewBox="0 0 120 90" className="w-full h-24" aria-hidden="true">
              <polygon
                points="60,18 90,70 30,70"
                fill={activeGrid === 'triangle' ? 'rgba(142, 47, 59, 0.14)' : 'none'}
                stroke="#0F172A"
                strokeWidth="1.5"
              />
              <polygon
                points="60,18 30,70 12,26"
                fill={activeGrid === 'triangle' ? 'rgba(56, 189, 248, 0.12)' : 'none'}
                stroke="#94A3B8"
                strokeWidth="1"
              />
              <polygon
                points="60,18 90,70 108,26"
                fill={activeGrid === 'triangle' ? 'rgba(56, 189, 248, 0.12)' : 'none'}
                stroke="#94A3B8"
                strokeWidth="1"
              />
              <polygon
                points="30,70 90,70 60,88"
                fill={activeGrid === 'triangle' ? 'rgba(56, 189, 248, 0.12)' : 'none'}
                stroke="#94A3B8"
                strokeWidth="1"
              />
              {activeGrid === 'triangle' && (
                <>
                  <motion.line
                    key="tri-1"
                    x1="60"
                    y1="52"
                    x2="34"
                    y2="38"
                    stroke="#8E2F3B"
                    strokeWidth="1.5"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.35 }}
                  />
                  <motion.line
                    key="tri-2"
                    x1="60"
                    y1="52"
                    x2="86"
                    y2="38"
                    stroke="#C4532D"
                    strokeWidth="1.5"
                    strokeDasharray="3 2"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.35, delay: 0.08 }}
                  />
                  <motion.line
                    key="tri-3"
                    x1="60"
                    y1="52"
                    x2="60"
                    y2="78"
                    stroke="#B87A14"
                    strokeWidth="1.5"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.35, delay: 0.16 }}
                  />
                </>
              )}
              <circle cx="60" cy="52" r="3.2" fill="#0F172A" />
            </svg>
            <div className="flex flex-col gap-xs">
              <span className="font-title text-title-sm text-on-surface">Triangle Grid</span>
              <span className="font-mono text-mono-sm text-cpcb-very-poor">
                3 different distances (12 neighbors)
              </span>
            </div>
          </button>

          {/* SQUARE */}
          <button
            type="button"
            onMouseEnter={() => setActiveGrid('square')}
            onClick={() => setActiveGrid('square')}
            className={`text-left p-md flex flex-col justify-between gap-md cursor-pointer transition-all duration-150 ${
              activeGrid === 'square'
                ? 'bg-hero-gradient border-2 border-primary'
                : 'bg-surface border border-outline hover:bg-surface-subtle'
            }`}
          >
            <svg viewBox="0 0 120 90" className="w-full h-24" aria-hidden="true">
              <rect
                x="44"
                y="29"
                width="32"
                height="32"
                fill={activeGrid === 'square' ? 'rgba(184, 122, 20, 0.14)' : 'none'}
                stroke="#0F172A"
                strokeWidth="1.5"
              />
              <rect
                x="12"
                y="29"
                width="32"
                height="32"
                fill={activeGrid === 'square' ? 'rgba(56, 189, 248, 0.12)' : 'none'}
                stroke="#94A3B8"
                strokeWidth="1"
              />
              <rect
                x="76"
                y="29"
                width="32"
                height="32"
                fill={activeGrid === 'square' ? 'rgba(56, 189, 248, 0.12)' : 'none'}
                stroke="#94A3B8"
                strokeWidth="1"
              />
              <rect
                x="76"
                y="-3"
                width="32"
                height="32"
                fill={activeGrid === 'square' ? 'rgba(184, 122, 20, 0.10)' : 'none'}
                stroke="#CBD5E1"
                strokeWidth="1"
              />
              {activeGrid === 'square' && (
                <>
                  <motion.line
                    key="sq-1"
                    x1="60"
                    y1="45"
                    x2="28"
                    y2="45"
                    stroke="#0F172A"
                    strokeWidth="1.5"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.35 }}
                  />
                  <motion.line
                    key="sq-2"
                    x1="60"
                    y1="45"
                    x2="92"
                    y2="13"
                    stroke="#B87A14"
                    strokeWidth="1.5"
                    strokeDasharray="3 2"
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    transition={{ duration: 0.35, delay: 0.1 }}
                  />
                </>
              )}
              <circle cx="60" cy="45" r="3.2" fill="#0F172A" />
            </svg>
            <div className="flex flex-col gap-xs">
              <span className="font-title text-title-sm text-on-surface">Square Grid</span>
              <span className="font-mono text-mono-sm text-cpcb-moderate">
                2 different distances (1.0× vs 1.41×)
              </span>
            </div>
          </button>

          {/* HEXAGON */}
          <button
            type="button"
            onMouseEnter={() => setActiveGrid('hexagon')}
            onClick={() => setActiveGrid('hexagon')}
            className={`text-left p-md flex flex-col justify-between gap-md cursor-pointer transition-all duration-150 ${
              activeGrid === 'hexagon'
                ? 'bg-hero-gradient border-2 border-primary'
                : 'bg-surface border border-outline hover:bg-surface-subtle'
            }`}
          >
            <svg viewBox="0 0 120 90" className="w-full h-24" aria-hidden="true">
              {/* Ring-1 neighbors */}
              {[
                [60, 17],
                [84, 31],
                [84, 59],
                [60, 73],
                [36, 59],
                [36, 31],
              ].map(([cx, cy], i) => (
                <g key={i}>
                  <polygon
                    points={`${cx},${cy - 14} ${cx + 12},${cy - 7} ${cx + 12},${cy + 7} ${cx},${cy + 14} ${cx - 12},${cy + 7} ${cx - 12},${cy - 7}`}
                    fill={activeGrid === 'hexagon' ? 'rgba(31, 122, 90, 0.12)' : 'none'}
                    stroke="#94A3B8"
                    strokeWidth="0.9"
                  />
                  {activeGrid === 'hexagon' && (
                    <motion.line
                      key={`hex-ray-${i}`}
                      x1="60"
                      y1="45"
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
                points="60,31 72,38 72,52 60,59 48,52 48,38"
                fill="rgba(56, 189, 248, 0.18)"
                stroke="#0F172A"
                strokeWidth="1.75"
              />
              <circle cx="60" cy="45" r="3.5" fill="#0F172A" />
            </svg>
            <div className="flex flex-col gap-xs">
              <span className="font-title text-title-sm text-on-surface">Hexagon Grid</span>
              <span className="font-mono text-mono-sm text-cpcb-good">
                1 equal distance across 6 neighbors
              </span>
            </div>
          </button>
        </div>

        {/* Scroll-linked Scale Ladder (useScroll + useTransform GPU scaleX) */}
        <div
          ref={scaleRef}
          className="lg:col-span-6 border border-outline bg-canvas p-lg flex flex-col justify-between gap-sm"
        >
          <span className="font-label text-label-xs uppercase text-ink-muted">
            SCALE LADDER (SCROLL-LINKED FOOTPRINT COMPARISON)
          </span>

          <div className="flex flex-col divide-y divide-outline bg-surface border border-outline">
            {SCALE_ITEMS.map((item) => (
              <div
                key={item.label}
                className={`px-md py-sm flex flex-col gap-xs ${
                  item.highlight ? 'bg-surface-subtle' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-md">
                  <span className="font-mono text-mono-sm text-on-surface">{item.label}</span>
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
                    className={`h-full origin-left ${item.accent}`}
                    style={{
                      scaleX: barProgress,
                      width: `${Math.round(item.targetScale * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
