import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

interface MicroserviceSpec {
  id: string;
  name: string;
  desc: string;
  reads: string;
  writes: string;
  iamScope: string;
}

const SERVICES: MicroserviceSpec[] = [
  {
    id: 'fetcher',
    name: '1. fetcher',
    desc: 'Polls OpenAQ v3 (key + backup failover) + Open-Meteo AQ/Weather + fault batch',
    reads: 'EventBridge 1h rule / POST /pipeline/ingest',
    writes: 'Amazon SQS IngestQueue (batches of 10)',
    iamScope: 'sqs:SendMessage on IngestQueue; dynamodb:PutItem on RunsTable',
  },
  {
    id: 'ingester',
    name: '2. ingester',
    desc: 'SQS partial-batch consumer; isolates invalid schemas without DLQ loops',
    reads: 'SQS IngestQueue (+ DLQ maxReceiveCount=3)',
    writes: 'S3 bronze/source=<src>/ & S3 quarantine/reason=<CODE>/',
    iamScope: 's3:PutObject on bronze/* & quarantine/*; dynamodb:UpdateItem on RunsTable',
  },
  {
    id: 'cleaner',
    name: '3. cleaner',
    desc: 'Step 1: optional unit coercion, event_id dedup, CO check, CPCB basis, H3 v4',
    reads: 'S3 bronze/ (+ S3 quarantine/ when enable_unit_coercion=true)',
    writes: 'S3 silver/observations/ (partitioned Parquet overwrite)',
    iamScope: 's3:GetObject on bronze/* & quarantine/*; s3:PutObject/DeleteObject on silver/*',
  },
  {
    id: 'scorer',
    name: '4. scorer',
    desc: 'Step 2: confidence tiers, Elder/Cricket verdicts, 3D Pareto + 24h scans',
    reads: 'S3 silver/observations/ + data/grounds.json',
    writes: 'S3 gold/{assessments,reroutes,windows,dq_scorecard}/ + snapshot/latest.json',
    iamScope: 's3:GetObject on silver/*; s3:PutObject/DeleteObject on gold/*; sqs:GetQueueAttributes on DLQ',
  },
  {
    id: 'publisher',
    name: '5. publisher',
    desc: 'Step 3: partitions Gold snapshot into low-latency DynamoDB read items',
    reads: 'S3 gold/snapshot/latest.json',
    writes: 'DynamoDB SnapshotTable + RunsTable (SUCCEEDED)',
    iamScope: 's3:GetObject on gold/snapshot/*; dynamodb:BatchWriteItem/PutItem/UpdateItem',
  },
  {
    id: 'api',
    name: '6. api',
    desc: 'HTTP API Gateway handler serving snapshots, async triggers & preset Athena SQL',
    reads: 'DynamoDB SnapshotTable / RunsTable + Athena / Glue Catalog',
    writes: 'HTTP JSON responses + S3 athena-results/',
    iamScope: 'dynamodb:GetItem/Scan; lambda:InvokeFunction (Fetcher); states:StartExecution; athena:StartQueryExecution',
  },
];

export default function ArchitectureSection() {
  const [selectedServiceId, setSelectedServiceId] = useState<string>('cleaner');
  const [replayCount, setReplayCount] = useState(0);
  const [replayPhase, setReplayPhase] = useState<'idle' | 'replaying' | 'replayed'>('idle');

  const selectedService = SERVICES.find((s) => s.id === selectedServiceId) || SERVICES[0];

  const handleSimulateReplay = () => {
    setReplayPhase('replaying');
    setReplayCount((c) => c + 1);
    window.setTimeout(() => {
      setReplayPhase('replayed');
    }, 1500);
  };

  return (
    <section
      id="architecture"
      aria-label="Serverless AWS Architecture"
      className="px-xl py-2xl bg-pipeline-gradient border-b border-outline flex flex-col gap-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-md">
        <div className="flex flex-col gap-xs">
          <h2 className="font-headline text-headline-md text-on-surface">
            02 · Serverless AWS Architecture
          </h2>
          <span className="font-mono text-mono-sm text-ink-muted">
            6 ISOLATED LAMBDA MICROSERVICES · NO SPARK · NO DATABRICKS · NO LLMS
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-md">
          <AnimatePresence mode="wait">
            <motion.span
              key={replayPhase}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.18 }}
              className={`font-mono text-mono-sm px-sm py-xs border ${
                replayPhase === 'replayed'
                  ? 'border-cpcb-good bg-surface text-cpcb-good'
                  : replayPhase === 'replaying'
                    ? 'border-cpcb-moderate bg-surface text-cpcb-moderate'
                    : 'border-cpcb-very-poor bg-surface text-cpcb-very-poor'
              }`}
            >
              {replayPhase === 'replayed' && '"82ug" → 82.0 µg/m³ · SILVER (0 duplicates)'}
              {replayPhase === 'replaying' && 'REPLAYING FROM S3 QUARANTINE → CLEANER...'}
              {replayPhase === 'idle' && '"82ug" → S3 quarantine/reason=BAD_UNIT_FORMAT/'}
            </motion.span>
          </AnimatePresence>

          <button
            type="button"
            onClick={handleSimulateReplay}
            className="px-md py-xs bg-primary text-on-primary rounded-sm border border-primary font-label text-label-xs hover:opacity-90 transition-opacity cursor-pointer"
          >
            Simulate Replay
          </button>
        </div>
      </div>

      {/* Horizontal SVG Schematic with Gliding Telemetry Packets */}
      <div className="bg-surface border border-outline p-lg overflow-x-auto">
        <svg
          viewBox="0 0 1340 195"
          className="w-full min-w-[1000px] h-auto block"
          role="img"
          aria-label="AWS Lambda Medallion pipeline diagram with animated telemetry packets and quarantine replay loop"
        >
          <defs>
            <marker id="arr-dark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#0F172A" />
            </marker>
            <marker id="arr-crimson" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#8E2F3B" />
            </marker>
            <path id="main-flow-path" d="M 65 50 L 1281 50" />
            <path id="quarantine-divert-path" d="M 450 50 L 450 135 L 655 135" />
            <path id="replay-loop-path" d="M 655 135 L 845 135 L 845 50 L 1147 50" />
          </defs>

          {/* Orthogonal Connectors */}
          <line x1="123" y1="50" x2="148" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />
          <line x1="250" y1="50" x2="275" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />
          <line x1="369" y1="50" x2="394" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />
          <line x1="502" y1="50" x2="536" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />
          <line x1="632" y1="50" x2="656" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />
          <line x1="908" y1="50" x2="932" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />
          <line x1="1060" y1="50" x2="1084" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />
          <line x1="1206" y1="50" x2="1228" y2="50" stroke="#0F172A" strokeWidth="1.5" markerEnd="url(#arr-dark)" />

          {/* Quarantine Divert + Dashed Replay Loop */}
          <path d="M 450 72 L 450 135 L 536 135" fill="none" stroke="#8E2F3B" strokeWidth="1.5" markerEnd="url(#arr-crimson)" />
          <path
            d="M 770 135 L 845 135 L 845 78"
            fill="none"
            stroke={replayPhase === 'replayed' ? '#1F7A5A' : '#8E2F3B'}
            strokeWidth="1.75"
            className="animate-dash-flow"
            markerEnd="url(#arr-crimson)"
          />

          {/* Pipeline Nodes (Clickable to inspect IAM & IO) */}
          <rect x="8" y="28" width="115" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
          <text x="65" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">EventBridge (1h)</text>

          <g className="cursor-pointer" onClick={() => setSelectedServiceId('fetcher')}>
            <rect
              x="152"
              y="28"
              width="98"
              height="44"
              fill={selectedServiceId === 'fetcher' ? '#EBF1F6' : '#FFFFFF'}
              stroke="#0F172A"
              strokeWidth={selectedServiceId === 'fetcher' ? '2' : '1.25'}
            />
            <text x="201" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">1. Fetcher</text>
          </g>

          <rect x="279" y="28" width="90" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
          <text x="324" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">SQS + DLQ</text>

          <g className="cursor-pointer" onClick={() => setSelectedServiceId('ingester')}>
            <rect
              x="398"
              y="28"
              width="104"
              height="44"
              fill={selectedServiceId === 'ingester' ? '#EBF1F6' : '#FFFFFF'}
              stroke="#0F172A"
              strokeWidth={selectedServiceId === 'ingester' ? '2' : '1.25'}
            />
            <text x="450" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">2. Ingester</text>
          </g>

          <rect x="540" y="28" width="92" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
          <text x="586" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">S3 bronze/</text>

          <g className="cursor-pointer" onClick={() => setSelectedServiceId('cleaner')}>
            <rect
              x="660"
              y="18"
              width="248"
              height="60"
              fill={selectedServiceId === 'cleaner' || selectedServiceId === 'scorer' || selectedServiceId === 'publisher' ? '#EBF1F6' : '#FFFFFF'}
              stroke="#0F172A"
              strokeWidth="1.5"
            />
            <text x="784" y="34" textAnchor="middle" fill="#475569" fontFamily="IBM Plex Mono, monospace" fontSize="10">STEP FUNCTIONS</text>
            <text x="784" y="56" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">3. Cleaner → 4. Scorer → 5. Pub</text>
          </g>

          <rect x="936" y="28" width="124" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
          <text x="998" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">S3 silver/ &amp; gold/</text>

          <rect x="1088" y="28" width="118" height="44" fill="#EBF1F6" stroke="#0F172A" strokeWidth="1" />
          <text x="1147" y="54" textAnchor="middle" fill="#0F172A" fontFamily="IBM Plex Mono, monospace" fontSize="11">DynamoDB + Athena</text>

          <g className="cursor-pointer" onClick={() => setSelectedServiceId('api')}>
            <rect x="1232" y="28" width="98" height="44" fill="#0F172A" stroke="#0F172A" strokeWidth="1" />
            <text x="1281" y="54" textAnchor="middle" fill="#FFFFFF" fontFamily="IBM Plex Mono, monospace" fontSize="11">6. API → UI</text>
          </g>

          <rect x="540" y="113" width="230" height="44" fill="#FFFFFF" stroke="#8E2F3B" strokeWidth="1.5" />
          <text x="655" y="139" textAnchor="middle" fill="#8E2F3B" fontFamily="IBM Plex Mono, monospace" fontSize="11">S3 quarantine/reason=&lt;CODE&gt;/</text>
          <text x="858" y="139" fill="#8E2F3B" fontFamily="IBM Plex Mono, monospace" fontSize="11">Replay + Coercion ("82ug" → 82.0)</text>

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
            <rect key={replayCount} x="-5" y="-5" width="10" height="10" fill="#1F7A5A" stroke="#0F172A" strokeWidth="1.5">
              <animateMotion dur="1.5s" repeatCount="1" fill="freeze">
                <mpath href="#replay-loop-path" />
              </animateMotion>
            </rect>
          )}
        </svg>
      </div>

      {/* Clickable 6-Service Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 border border-outline bg-surface divide-y sm:divide-y-0 sm:divide-x divide-outline font-mono text-mono-sm">
        {SERVICES.map((svc) => {
          const active = svc.id === selectedServiceId;
          return (
            <button
              key={svc.id}
              type="button"
              onClick={() => setSelectedServiceId(svc.id)}
              className={`text-left p-md flex flex-col gap-xs cursor-pointer transition-colors duration-150 ${
                active ? 'bg-primary text-on-primary' : 'hover:bg-surface-subtle text-on-surface'
              }`}
            >
              <span className="font-semibold">{svc.name}</span>
              <span className={active ? 'text-slate-300' : 'text-ink-muted'}>{svc.desc.split(';')[0]}</span>
            </button>
          );
        })}
      </div>

      {/* Flat Hairline IAM & I/O Inspector Drawer */}
      <AnimatePresence mode="wait">
        <motion.div
          key={selectedService.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          className="border border-outline bg-surface p-lg grid grid-cols-1 md:grid-cols-3 gap-md font-mono text-mono-sm"
        >
          <div className="flex flex-col gap-xs">
            <span className="text-ink-muted uppercase">READS FROM</span>
            <span className="text-on-surface">{selectedService.reads}</span>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="text-ink-muted uppercase">WRITES TO</span>
            <span className="text-on-surface">{selectedService.writes}</span>
          </div>
          <div className="flex flex-col gap-xs">
            <span className="text-ink-muted uppercase">LEAST-PRIVILEGE IAM SCOPE</span>
            <span className="text-cpcb-good">{selectedService.iamScope}</span>
          </div>
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
