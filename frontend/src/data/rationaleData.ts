export type ArchNodeId =
  | 'eventbridge'
  | 'fetcher'
  | 'sqs_dlq'
  | 'ingester'
  | 's3_bronze'
  | 's3_quarantine'
  | 'step_functions'
  | 'cleaner'
  | 'scorer'
  | 'publisher'
  | 's3_silver_gold'
  | 'dynamodb'
  | 'glue'
  | 'athena'
  | 'api_gateway'
  | 'amplify';

export interface ArchitectureNodeRationale {
  id: ArchNodeId;
  label: string;
  role: string;
  whyChosen: string;
  inputOutput: string;
  ifItFails: string;
}

export const ARCHITECTURE_NODES: ArchitectureNodeRationale[] = [
  {
    id: 'eventbridge',
    label: 'EventBridge',
    role: 'Triggers scheduled hourly ingestion without running any idle server.',
    whyChosen: 'Serverless cron rule (`rate(1 hour)`) toggled by `EnableSchedule` param; avoids paying for an always-on scheduler container.',
    inputOutput: 'Hourly UTC schedule -> Async invoke of services/fetcher/',
    ifItFails: 'Missed slot self-heals on next hourly run or manual POST /pipeline/ingest.',
  },
  {
    id: 'fetcher',
    label: 'Fetcher',
    role: 'Polls OpenAQ v3 (with key failover), Open-Meteo AQ/Weather, and optional fault injector.',
    whyChosen: 'Isolates flaky external HTTP APIs and key failover from cleaning, scoring, and user-facing reads.',
    inputOutput: 'EventBridge / POST /pipeline/ingest -> SQS IngestQueue (batches of 10)',
    ifItFails: 'OpenAQ 401/403/429 fails over to backup key; if OpenAQ still fails, Open-Meteo CAMS continues.',
  },
  {
    id: 'sqs_dlq',
    label: 'SQS + DLQ',
    role: 'Decouples bursty ingestion from S3 writes and isolates poison pills.',
    whyChosen: 'Buffers batch spikes and routes unrecoverable transport failures after maxReceiveCount=3 to IngestDLQ instead of losing payloads.',
    inputOutput: 'Fetcher JSON messages -> BatchSize 10 triggers to Ingester (DLQ after 3 attempts)',
    ifItFails: 'Messages stay safely in IngestQueue/IngestDLQ and dlq_count surfaces on /pipeline.',
  },
  {
    id: 'ingester',
    label: 'Ingester',
    role: 'Validates schema/units and separates valid raw records from invalid rejects.',
    whyChosen: 'Uses SQS ReportBatchItemFailures so valid rows still land in bronze/ while schema rejects route cleanly to quarantine/.',
    inputOutput: 'SQS batch -> s3://<bucket>/bronze/source=<src>/ & s3://<bucket>/quarantine/reason=<CODE>/',
    ifItFails: 'Only transient S3 ClientErrors return batchItemFailures; schema rejects never loop to DLQ.',
  },
  {
    id: 's3_bronze',
    label: 'S3 Bronze',
    role: 'Immutable append-only NDJSON store preserving original ingested payloads.',
    whyChosen: 'Enables safe parser bugfixes and deterministic replay without re-calling external APIs or spinning up Spark/Databricks.',
    inputOutput: 'Ingester NDJSON -> Cleaner full-dataset read',
    ifItFails: 'SSE-AES256 durable S3 storage; Cleaner skips missing runs cleanly.',
  },
  {
    id: 's3_quarantine',
    label: 'S3 Quarantine',
    role: 'Isolates malformed records partitioned by reason=<CODE>/dt=YYYY-MM-DD/.',
    whyChosen: 'Prevents bad units ("82ug") or us_epa scale payloads from polluting NAQI metrics while keeping recoverable rows replayable.',
    inputOutput: 'Ingester rejects -> Cleaner replay (when enable_unit_coercion=true) & Athena quarantine_events',
    ifItFails: 'Invalid rows stay isolated from Silver/Gold; zero impact on live dashboard reads.',
  },
  {
    id: 'step_functions',
    label: 'Step Functions',
    role: 'Orchestrates the deterministic Medallion ETL DAG (Cleaner -> Scorer -> Publisher).',
    whyChosen: 'Visual auditable Standard workflow passing lightweight S3 pointers with Retry and Catch failure recording in DynamoDB.',
    inputOutput: '{"run_id","enable_unit_coercion","trigger"} -> SilverClean -> GoldScore -> PublishSnapshot',
    ifItFails: 'Catch state writes status=FAILED + error_detail to RunsTable; safe to re-run POST /pipeline/replay.',
  },
  {
    id: 'cleaner',
    label: 'Cleaner',
    role: 'Applies optional unit coercion, SHA-256 event_id dedup, CO unit conversion, and H3 v4.',
    whyChosen: 'Dedicated Lambda with least-privilege read on bronze/quarantine and clean overwrite on silver/; avoids Databricks/EMR startup cost.',
    inputOutput: 'S3 bronze/ (+ quarantine/ on replay) -> s3://<bucket>/silver/observations/ (Parquet)',
    ifItFails: 'Silver prefix is atomically rewritten only on completion; Step Functions Catch logs FAILED.',
  },
  {
    id: 'scorer',
    label: 'Scorer',
    role: 'Computes Graph 1 confidence tiers, road-mode verdicts, 3D Pareto alternates, and 24h scans.',
    whyChosen: 'Separates domain scoring from cleaning so rule tweaks re-run over Silver without re-ingesting raw APIs.',
    inputOutput: 'S3 silver/ + corridor centroids -> S3 gold/{assessments,reroutes,windows,dq_scorecard}/ & snapshot/latest.json',
    ifItFails: 'Previous DynamoDB SnapshotTable items remain intact serving users until a clean run succeeds.',
  },
  {
    id: 'publisher',
    label: 'Publisher',
    role: 'Partitions Gold snapshot JSON into fast-read DynamoDB items and marks run SUCCEEDED.',
    whyChosen: 'Keeps DynamoDB items well below the 400 KB limit (GROUND#, RECOMMEND#, GRAPH#, WINDOWS#, META#) with Decimal float safety.',
    inputOutput: 'S3 gold/snapshot/latest.json -> DynamoDB SnapshotTable + RunsTable',
    ifItFails: 'Idempotent BatchWriteItem retries safely; zero partial Silver/Gold corruption.',
  },
  {
    id: 's3_silver_gold',
    label: 'S3 Silver/Gold Parquet',
    role: 'Columnar partitioned lakehouse tables for historical analytics and Athena SQL.',
    whyChosen: 'Typed Parquet via AWSSDKPandas layer avoids Spark/EMR cluster overhead and enforces Glue-aligned Int64/double schemas.',
    inputOutput: 'Cleaner & Scorer DataFrames -> Partitioned Parquet in silver/observations/ & gold/*',
    ifItFails: 'Clean prefix overwrite guarantees zero duplicate Parquet files across repeated replays.',
  },
  {
    id: 'dynamodb',
    label: 'DynamoDB',
    role: 'Serves sub-10ms dashboard snapshots for /grounds, /recommend, /graph, /windows, and /metrics.',
    whyChosen: 'PAY_PER_REQUEST serverless reads with zero RDS VPC cold starts or Athena query latency on every UI load.',
    inputOutput: 'Publisher batch writes -> API Gateway Lambda single-key GetItem reads',
    ifItFails: 'Last published snapshot remains readable; replay refreshes all partitions atomically.',
  },
  {
    id: 'glue',
    label: 'Glue Data Catalog',
    role: 'Provides serverless Hive DDL schemas with partition projection (zero Spark ETL jobs).',
    whyChosen: 'Enables immediate Athena queries over S3 JSONL/Parquet using partition projection without running Glue crawlers.',
    inputOutput: 'SAM CloudFormation DDL -> Athena schema resolution for 4 lakehouse tables',
    ifItFails: 'DDL-only metadata; updating partition schemas requires only a CloudFormation stack update.',
  },
  {
    id: 'athena',
    label: 'Athena',
    role: 'Executes 3 allow-listed read-only SQL proof queries directly over S3 lakehouse tables.',
    whyChosen: 'Zero-cluster serverless SQL returning real QueryExecutionId and bytes_scanned proof without exposing free-form SQL.',
    inputOutput: 'GET /pipeline/sql/{query_id} -> S3 scan -> columns, rows, bytes_scanned',
    ifItFails: 'Non-allowlisted query_id returns HTTP 400; empty lakehouse partitions return 0 rows cleanly.',
  },
  {
    id: 'api_gateway',
    label: 'API Gateway',
    role: 'Exposes the 8 REST endpoints with CORS and async triggers for ingest & replay.',
    whyChosen: 'HTTP API v2 offers low latency and clean Lambda integration with zero EC2/ALB management.',
    inputOutput: 'HTTPS requests -> ApiFunction -> DynamoDB / async Fetcher / Step Functions / Athena',
    ifItFails: 'Returns structured 4xx/5xx JSON without leaking stack traces or API keys.',
  },
  {
    id: 'amplify',
    label: 'Amplify UI',
    role: 'Hosts the React + TypeScript + MapLibre + deck.gl SPA with /_redirects routing.',
    whyChosen: 'Static CDN hosting wired directly to VITE_API_BASE_URL with zero backend server maintenance.',
    inputOutput: 'dist/ static bundle -> Browser SPA calling API Gateway REST endpoints',
    ifItFails: 'SPA _redirects rewrite keeps /advisor, /map, and /pipeline deep links working.',
  },
];

export const WHY_H3_RATIONALE = {
  triangle: {
    title: 'Triangle Grid — Why NOT used',
    summary: '12 neighbors across 3 distinct centroid distances; alternating up/down triangle orientations complicate ring-1 catchment lookup and neighborhood aggregation.',
    points: [
      '3 unequal neighbor distances distort radial air-quality station interpolation.',
      'Alternating triangle parity complicates spatial roll-ups.',
    ],
  },
  square: {
    title: 'Square Grid — Why NOT used',
    summary: '8 neighbors across 2 distances (orthogonal 1.0× vs. diagonal 1.41×); corner cells over-weight or under-weight diagonal monitors compared to side neighbors.',
    points: [
      'Diagonal neighbors sit 41% farther than edge neighbors.',
      'Creates directional bias along urban road grids.',
    ],
  },
  hexagon: {
    title: 'Hexagon Grid (H3) — Why hex-air-lane Uses It',
    summary: '6 equidistant neighbors with 1 uniform centroid distance across ring-1, giving isotropic station catchments and clean parent/child roll-ups across resolutions.',
    points: [
      'Uniform distance from center to all 6 neighbors (zero diagonal corner distortion).',
      'Hierarchical H3 Res 8 -> Res 7 -> Res 4 indexing without Spark.',
    ],
  },
} as const;

export const SCALE_LADDER_RATIONALE = [
  {
    id: 'res8',
    label: 'H3 Res 8 (~0.74 km²)',
    note: 'ground hex view',
    areaKm2: 0.74,
    barColor: 'bg-[#1F7A5A]',
    highlight: false,
    why: 'Matches road-corridor segment scale (~531 m edge) so each Delhi NCR corridor maps to a distinct crisp 3D hexagon without implying street-corner precision.',
  },
  {
    id: 'res7',
    label: 'H3 Res 7 (~5.16 km²)',
    note: 'local grouping',
    areaKm2: 5.16,
    barColor: 'bg-[#B87A14]',
    highlight: false,
    why: 'Groups nearby corridors and OpenAQ stations into local neighborhood bins (~1.41 km edge) for city-wide exposure context.',
  },
  {
    id: 'cams',
    label: 'CAMS 0.4° × 0.4° (~1,740 km² rect at 28.6°N)',
    note: '44.5 × 39.1 km rect · NOT H3',
    areaKm2: 1740,
    barColor: 'bg-[#8E2F3B]',
    highlight: true,
    why: 'Open-Meteo CAMS global forecasts snap to a rectangular 0.4° × 0.4° grid (~44.5 × 39.1 km ≈ 1,740 km² near Delhi). Shown explicitly as a rectangle so coarse model estimates are never mistaken for street sensors.',
  },
  {
    id: 'res4',
    label: 'H3 Res 4 (~1,770 km²)',
    note: 'scale_illustration_only',
    areaKm2: 1770,
    barColor: 'bg-[#5B636C]',
    highlight: false,
    why: 'Included strictly as a coarse hexagonal scale reference (res4_role: "scale_illustration_only") — never used as a CAMS model grid boundary.',
  },
] as const;

export const FEATURE_RATIONALES: Record<string, { title: string; why: string; guardrail: string }> = {
  f1: {
    title: '01 · Decoupled Confidence vs. Exposure',
    why: 'A single AQI color conflates sensor reliability with air cleanliness. A station 0.4 km away reading PM2.5 = 260 µg/m³ must read HIGH CONFIDENCE + SEVERE, never "safe".',
    guardrail: 'exposure_band and confidence_tier are separate fields; blending weights emit is_calibrated_probability: false.',
  },
  f2: {
    title: '02 · Honest Metric Basis & Completeness Gate',
    why: 'Official CPCB NAQI requires >= 3 pollutants (including PM2.5 or PM10) and >= 16h of data. Modeled CAMS 3-hourly series cannot be labeled as station-based official AQI.',
    guardrail: 'Emits CPCB_NAQI_STATION_BASED, CPCB_BREAKPOINT_MODEL_ESTIMATE, or HOURLY_PM25_PROXY + INSUFFICIENT_FOR_NAQI.',
  },
  f3: {
    title: '03 · Walk / 2-Wheeler vs. Car / Highway (2h) Engine',
    why: 'Arbitrary decimal weights hide visibility and exertion trade-offs. Published CPCB bands + IMD fog visibility + explicit road/weather chips keep every verdict auditable.',
    guardrail: 'Car / Highway (2h) evaluates the worst peak across the full 2-hour [t, t+1] travel window plus lighting and fog checks.',
  },
  f4: {
    title: '04 · Quarantine & Idempotent Replay',
    why: 'Bad units ("82ug") or us_epa scale rows should never crash a batch or silently mix US EPA (Good <= 9 µg/m³) with India CPCB (Good <= 30 µg/m³).',
    guardrail: 'Deterministic SHA-256 event_id deduplication ensures repeated replays yield identical Silver/Gold row counts.',
  },
  f5: {
    title: '05 · 3D Pareto Ranking + Confidence Guard (No Dijkstra)',
    why: 'Across 12 Delhi road corridors, road-graph Dijkstra adds complexity without live turn costs. 3D Pareto over (band, confidence, straight_line_km) + 7-key tie-breaker is deterministic.',
    guardrail: 'LOW-confidence candidates go to low_confidence_fallbacks[] so modeled cells never beat station-backed corridors.',
  },
  f6: {
    title: '06 · Allow-Listed Athena SQL Proof',
    why: 'Client-submitted SQL creates injection and runaway S3 scan risks. Three preset queries prove real Glue + Parquet analytics with bounded cost.',
    guardrail: 'Returns HTTP 400 for any query_id outside {quarantine_breakdown, freshness_lag_p95, zone_exposure_rank}.',
  },
};
