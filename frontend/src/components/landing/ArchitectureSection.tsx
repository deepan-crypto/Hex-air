import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ARCHITECTURE_NODES } from '../../data/rationaleData';
import {
  ActionButton,
  IndeterminateBar,
  StatusBanner,
  stageBoxClasses,
  type ActionState,
  type StageVisualState,
  type ToastNotice,
} from '../ui/ActionFeedback';

interface ArchitectureSectionProps {
  onNotify?: (notice: ToastNotice) => void;
}

const REPLAY_STEPS = ['s3_quarantine', 'step_functions', 'cleaner', 'scorer', 'publisher', 's3_silver_gold', 'dynamodb'] as const;

export default function ArchitectureSection({ onNotify }: ArchitectureSectionProps) {
  const [selectedId, setSelectedId] = useState<string>('ingester');
  const [replayState, setReplayState] = useState<ActionState>('idle');
  const [replayStepIdx, setReplayStepIdx] = useState<number>(-1);
  const [replayCount, setReplayCount] = useState(0);
  const [lastBanner, setLastBanner] = useState<string | null>(null);
  const [bannerTone, setBannerTone] = useState<'idle' | 'running' | 'done' | 'error'>('idle');

  const selectedNode =
    ARCHITECTURE_NODES.find((n) => n.id === selectedId) || ARCHITECTURE_NODES[0];

  const getNodeVisualState = (nodeId: string): StageVisualState => {
    if (replayState === 'running') {
      const idx = REPLAY_STEPS.indexOf(nodeId as (typeof REPLAY_STEPS)[number]);
      if (idx === replayStepIdx) return 'running';
      if (idx >= 0 && idx < replayStepIdx) return 'done';
    }
    if (replayState === 'done' && REPLAY_STEPS.includes(nodeId as (typeof REPLAY_STEPS)[number])) {
      return 'done';
    }
    return selectedId === nodeId ? 'selected' : 'idle';
  };

  const handleSimulateReplay = () => {
    if (replayState === 'running') return;
    setReplayState('running');
    setReplayCount((c) => c + 1);
    setReplayStepIdx(0);
    setBannerTone('running');
    setLastBanner('Replaying S3 quarantine/reason=BAD_UNIT_FORMAT/ -> Cleaner -> Scorer -> Publisher...');

    REPLAY_STEPS.forEach((_, idx) => {
      window.setTimeout(() => {
        setReplayStepIdx(idx);
      }, idx * 240);
    });

    window.setTimeout(() => {
      setReplayState('done');
      setReplayStepIdx(REPLAY_STEPS.length);
      const stamp = new Date().toTimeString().slice(0, 8);
      const summary = `✓ DONE · ${stamp} · "82ug" coerced to 82.0 · Silver deduped · 0 duplicates · Step Functions SUCCEEDED`;
      setBannerTone('done');
      setLastBanner(summary);
      onNotify?.({ id: String(Date.now()), tone: 'done', message: summary });

      window.setTimeout(() => {
        setReplayState('idle');
        setReplayStepIdx(-1);
      }, 2500);
    }, REPLAY_STEPS.length * 240 + 180);
  };

  return (
    <section
      id="architecture"
      aria-label="Serverless AWS Architecture"
      className="relative px-xl py-2xl bg-canvas border-b border-outline flex flex-col gap-lg"
    >
      <div className="absolute top-0 left-0 right-0">
        <IndeterminateBar active={replayState === 'running'} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h2 className="font-headline text-headline-md text-on-surface">
            02 · Serverless AWS Architecture
          </h2>
          <span className="font-mono text-mono-sm text-ink-muted">
            CLICK ANY OF THE 16 NODES TO INSPECT ROLE, WHY CHOSEN, I/O CONTRACT &amp; FAILURE PATH
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-md">
          <AnimatePresence mode="wait">
            <motion.span
              key={`${replayState}-${replayCount}`}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.16 }}
              className={`font-mono text-mono-sm px-sm py-xs border ${
                replayState === 'done'
                  ? 'bg-[#EAF4EF] border-[#1F7A5A] text-[#14553E]'
                  : replayState === 'running'
                    ? 'bg-[#FDF5E6] border-[#B87A14] text-[#7A4E08]'
                    : 'bg-[#FFFFFF] border-[#D8DCE0] text-[#8E2F3B]'
              }`}
            >
              {replayState === 'done' && '✓ "82ug" → 82.0 µg/m³ · SILVER (0 duplicates)'}
              {replayState === 'running' && 'REPLAYING FROM QUARANTINE → CLEANER...'}
              {replayState !== 'done' && replayState !== 'running' && '"82ug" → S3 quarantine/reason=BAD_UNIT_FORMAT/'}
            </motion.span>
          </AnimatePresence>

          <ActionButton
            id="btn-simulate-replay"
            variant="primary"
            state={replayState}
            idleLabel="Simulate Replay"
            runningLabel="Replaying DAG…"
            doneLabel="✓ Replayed (0 dupes)"
            onClick={handleSimulateReplay}
          />
        </div>
      </div>

      {/* Persistent Inline Result Strip */}
      <StatusBanner tone={bannerTone} message={lastBanner} />

      {/* Interactive SVG Pipeline Schematic */}
      <div className="bg-surface border border-outline p-lg overflow-x-auto">
        <svg
          viewBox="0 0 1340 198"
          className="w-full min-w-[1000px] h-auto block"
          role="img"
          aria-label="AWS Lambda Medallion pipeline diagram with animated telemetry packets and quarantine replay loop"
        >
          <defs>
            <marker id="arr-dark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#111315" />
            </marker>
            <marker id="arr-crimson" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#8E2F3B" />
            </marker>
            <path id="main-flow-path" d="M 65 50 L 1281 50" />
            <path id="quarantine-divert-path" d="M 450 50 L 450 135 L 655 135" />
            <path id="replay-loop-path" d="M 655 135 L 845 135 L 845 50 L 1147 50" />
          </defs>

          {/* Orthogonal Connectors */}
          <line x1="123" y1="50" x2="148" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />
          <line x1="250" y1="50" x2="275" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />
          <line x1="369" y1="50" x2="394" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />
          <line x1="502" y1="50" x2="536" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />
          <line x1="632" y1="50" x2="656" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />
          <line x1="908" y1="50" x2="932" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />
          <line x1="1060" y1="50" x2="1084" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />
          <line x1="1206" y1="50" x2="1228" y2="50" stroke="#111315" strokeWidth="1.25" markerEnd="url(#arr-dark)" />

          {/* Quarantine Divert + Replay Loop */}
          <path d="M 450 72 L 450 135 L 536 135" fill="none" stroke="#8E2F3B" strokeWidth="1.25" markerEnd="url(#arr-crimson)" />
          <path
            d="M 770 135 L 845 135 L 845 78"
            fill="none"
            stroke={replayState === 'done' ? '#1F7A5A' : '#8E2F3B'}
            strokeWidth="1.75"
            className="animate-dash-flow"
            markerEnd="url(#arr-crimson)"
          />

          {/* SVG Clickable Nodes */}
          {[
            { id: 'eventbridge', x: 8, y: 28, w: 115, h: 44, label: 'EventBridge (1h)' },
            { id: 'fetcher', x: 152, y: 28, w: 98, h: 44, label: '1. Fetcher' },
            { id: 'sqs_dlq', x: 279, y: 28, w: 90, h: 44, label: 'SQS + DLQ' },
            { id: 'ingester', x: 398, y: 28, w: 104, h: 44, label: '2. Ingester' },
            { id: 's3_bronze', x: 540, y: 28, w: 92, h: 44, label: 'S3 bronze/' },
            { id: 's3_silver_gold', x: 936, y: 28, w: 124, h: 44, label: 'S3 silver/ & gold/' },
            { id: 'dynamodb', x: 1088, y: 28, w: 118, h: 44, label: 'DynamoDB + Glue' },
            { id: 'api_gateway', x: 1232, y: 28, w: 98, h: 44, label: '6. API → UI' },
          ].map((n) => {
            const st = getNodeVisualState(n.id);
            const fill =
              st === 'running'
                ? '#FDF5E6'
                : st === 'done'
                  ? '#EAF4EF'
                  : st === 'selected'
                    ? '#111315'
                    : '#FFFFFF';
            const stroke =
              st === 'running' ? '#B87A14' : st === 'done' ? '#1F7A5A' : '#111315';
            const textFill = st === 'selected' ? '#FFFFFF' : '#111315';
            return (
              <g key={n.id} className="cursor-pointer" onClick={() => setSelectedId(n.id)}>
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={st === 'idle' ? 1 : 2}
                />
                <text
                  x={n.x + n.w / 2}
                  y={n.y + 26}
                  textAnchor="middle"
                  fill={textFill}
                  fontFamily="IBM Plex Mono, monospace"
                  fontSize="11"
                >
                  {n.label}
                </text>
              </g>
            );
          })}

          {/* Step Functions Container */}
          {(() => {
            const st = getNodeVisualState('step_functions');
            return (
              <g className="cursor-pointer" onClick={() => setSelectedId('step_functions')}>
                <rect
                  x="660"
                  y="18"
                  width="248"
                  height="60"
                  fill={st === 'running' ? '#FDF5E6' : st === 'done' ? '#EAF4EF' : '#FFFFFF'}
                  stroke={st === 'running' ? '#B87A14' : st === 'done' ? '#1F7A5A' : '#111315'}
                  strokeWidth={st === 'selected' || st === 'running' || st === 'done' ? 2 : 1.25}
                />
                <text x="784" y="34" textAnchor="middle" fill="#5B636C" fontFamily="IBM Plex Mono, monospace" fontSize="10">
                  STEP FUNCTIONS {st === 'running' ? '· RUNNING' : st === 'done' ? '· ✓' : ''}
                </text>
                <text x="784" y="56" textAnchor="middle" fill="#111315" fontFamily="IBM Plex Mono, monospace" fontSize="11">
                  3. Cleaner → 4. Scorer → 5. Pub
                </text>
              </g>
            );
          })()}

          {/* S3 Quarantine Box */}
          {(() => {
            const st = getNodeVisualState('s3_quarantine');
            return (
              <g className="cursor-pointer" onClick={() => setSelectedId('s3_quarantine')}>
                <rect
                  x="540"
                  y="113"
                  width="230"
                  height="44"
                  fill={st === 'running' ? '#FDF5E6' : st === 'done' ? '#EAF4EF' : '#FFFFFF'}
                  stroke={st === 'done' ? '#1F7A5A' : '#8E2F3B'}
                  strokeWidth={st === 'selected' || st === 'running' || st === 'done' ? 2 : 1.5}
                />
                <text
                  x="655"
                  y="139"
                  textAnchor="middle"
                  fill={st === 'done' ? '#14553E' : '#8E2F3B'}
                  fontFamily="IBM Plex Mono, monospace"
                  fontSize="11"
                >
                  S3 quarantine/reason=&lt;CODE&gt;/
                </text>
              </g>
            );
          })()}

          <text x="858" y="139" fill="#8E2F3B" fontFamily="IBM Plex Mono, monospace" fontSize="11">
            Replay + Coercion ("82ug" → 82.0)
          </text>

          {/* Gliding Square Telemetry Packets */}
          <rect x="-4" y="-4" width="8" height="8" fill="#1F7A5A" stroke="#FFFFFF" strokeWidth="1">
            <animateMotion dur="4.2s" repeatCount="indefinite">
              <mpath href="#main-flow-path" />
            </animateMotion>
          </rect>
          <rect x="-4" y="-4" width="8" height="8" fill="#8E2F3B" stroke="#FFFFFF" strokeWidth="1">
            <animateMotion dur="2.8s" repeatCount="indefinite">
              <mpath href="#quarantine-divert-path" />
            </animateMotion>
          </rect>
          {replayCount > 0 && (
            <rect key={replayCount} x="-5" y="-5" width="10" height="10" fill="#B87A14" stroke="#111315" strokeWidth="1.5">
              <animateMotion dur="1.6s" repeatCount="1" fill="freeze">
                <mpath href="#replay-loop-path" />
              </animateMotion>
            </rect>
          )}
        </svg>
      </div>

      {/* All 16 Clickable Architecture Node Chips */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-sm font-mono text-mono-sm">
        {ARCHITECTURE_NODES.map((node) => {
          const st = getNodeVisualState(node.id);
          return (
            <button
              key={node.id}
              type="button"
              onClick={() => setSelectedId(node.id)}
              className={`text-left px-sm py-xs rounded-sm flex items-center justify-between gap-xs cursor-pointer transition-all duration-100 ${stageBoxClasses(st)}`}
            >
              <span className="truncate font-semibold">{node.label}</span>
              <span className="shrink-0 text-[10px]">
                {st === 'running' && 'RUN'}
                {st === 'done' && '✓'}
                {st === 'selected' && '●'}
              </span>
            </button>
          );
        })}
      </div>

      {/* 4-Field Rationale Drawer Directly Underneath */}
      <AnimatePresence mode="wait">
        <motion.div
          key={selectedNode.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          className="border-2 border-[#111315] bg-surface p-lg flex flex-col gap-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-sm border-b border-outline pb-sm">
            <span className="font-title text-title-sm text-on-surface">
              Why We Used {selectedNode.label}
            </span>
            <span className="font-mono text-mono-sm bg-[#111315] text-[#FFFFFF] px-xs py-0.5">
              ● ACTIVE INSPECTOR
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-md font-mono text-mono-sm">
            <div className="flex flex-col gap-xs">
              <span className="text-ink-muted uppercase">1. ROLE</span>
              <span className="font-body text-body-md text-on-surface">{selectedNode.role}</span>
            </div>
            <div className="flex flex-col gap-xs">
              <span className="text-ink-muted uppercase">2. WHY CHOSEN (VS. ALTERNATIVE)</span>
              <span className="font-body text-body-md text-on-surface">{selectedNode.whyChosen}</span>
            </div>
            <div className="flex flex-col gap-xs">
              <span className="text-ink-muted uppercase">3. INPUT → OUTPUT</span>
              <span className="text-on-surface">{selectedNode.inputOutput}</span>
            </div>
            <div className="flex flex-col gap-xs">
              <span className="text-ink-muted uppercase">4. IF IT FAILS</span>
              <span className="text-cpcb-good">{selectedNode.ifItFails}</span>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
