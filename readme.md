# HexLane

**AWS-native serverless microservices, Uber H3 geospatial lakehouse, and winter road-readiness advisor for Delhi NCR — answering one practical question: *"Can I take this road right now given winter fog and pollution?"***

> *AWS stack  · Region: `ap-south-1`*  
> **Live App:** `<AMPLIFY_URL>` · **API:** `<API_GATEWAY_URL>` · **Demo (<3 min):** `<YOUTUBE_URL>`

---

## Why HexLane

Checking a single AQI badge does not tell a commuter whether a Delhi winter road is workable right now. Four gaps shape HexLane's design:

1. **Sensor proximity & freshness:** A distant or hours-old monitor should not look identical to a nearby live station — and **high data confidence does not imply clean air or clear visibility**.
2. **AQI alone misses winter road context:** Under India's CPCB scale, breathing discomfort for older adults and people with heart or lung conditions can start in **Moderate (101–200)**, and the Satisfactory 24-hour PM2.5 cap (**60 µg/m³**) is **4× the WHO 2021 24-hour guideline (15 µg/m³)**. Beyond pollution, winter travel depends on **fog visibility (IMD tiers), relative humidity, WMO fog codes (`45`/`48`), low wind stagnation, rising trends, pullover/footpath comfort, and street lighting**.
3. **Model grids are not street sensors:** Global air-quality forecasts sit on coarse grids (`~45 km`). HexLane separates calculation basis from source provenance so modeled estimates are never labeled as official station-based AQI, and renders the coarse footprint directly on the map.
4. **Warnings need a next step:** Instead of stopping at a red alert, HexLane filters and ranks nearby alternate Delhi road corridors using confidence-guarded 3D Pareto ranking with explicit rejection codes and identifies better upcoming 24-hour windows.

*(Scientific boundary: **AQI data alone cannot calculate fog.** HexLane explicitly separates pollutant readings from meteorological visibility, humidity, and WMO weather codes, then merges both signals transparently into one auditable road-readiness verdict.)*

> **Disclaimer:** HexLane is a decision-support prototype, not medical advice, an official public-safety service, traffic-safety clearance, or live navigation/accident routing. Labels use *"Lower-hazard window"* rather than claiming any polluted or foggy condition is *"safe."* Always follow official IMD, CPCB, MoHFW, and Delhi Traffic Police advisories.

---

## Currently Implemented Scope: Delhi NCR Road Corridors

To preserve the deployed AWS backend pipeline, DynamoDB keys, S3 Parquet partitions, Athena SQL, and API contracts unchanged, the frontend maps the **12 curated `SIMULATED_CURATED` slots** in `data/grounds.json` to fog- and congestion-prone Delhi NCR road corridors via `frontend/src/data/roadCorridors.ts`:

| # | Delhi Road Corridor | Corridor Type / Belt |
|---|---|---|
| 1 | Outer Ring Road · IIT Gate – Chirag Delhi | Flyover / South |
| 2 | Outer Ring Road · Vikaspuri – Peera Garhi | Elevated / West |
| 3 | Outer Ring Road · Nehru Place – Okhla | Arterial / South-East |
| 4 | Outer Ring Road · Majnu Ka Tila – Burari | River-Belt / North |
| 5 | Outer Ring Road · Vasant Vihar – RK Puram | Arterial / South-West |
| 6 | Ring Road · Sarai Kale Khan – Ashram | High-Traffic / Central-East |
| 7 | Barapullah Elevated Road · JLN Stadium | Elevated / Central |
| 8 | DND Corridor · Ashram – Noida Link | Expressway / Yamuna Belt |
| 9 | Mathura Road · Bhairon Marg | Central Arterial |
| 10 | ITO Junction Corridor | Central Bottleneck |
| 11 | S.P. Mukherjee Marg | Old Delhi Arterial |
| 12 | Old Yamuna Bridge – Shastri Park | River-Crossing / East |

*(Note: Backend endpoints and DynamoDB partition keys retain their original `ground_id` and `persona=elder|cricket` identifiers; the frontend translates labels strictly at the presentation layer. Global city-point AQI & weather lookup via `/explore` is documented below as an optional additive route.)*

---

## User Experience

### Landing Page (`/`) — Visual First
- **Hero Question & Interactive 3D H3 Delhi Road Map** (MapLibre GL JS + deck.gl `H3HexagonLayer`): answers *"Can you take this road in Delhi winter fog & pollution?"* Clicking any hex opens a sharp floating preview showing **Road Name**, bold **`GO / CAUTION / DELAY / AVOID`** banner, separate **`POLLUTION (CPCB)`** and **`FOG (IMD visibility)`** cells, independent **`CONFIDENCE`** tier, `metric_basis`, and sensor freshness.
- **Resolution Honesty Overlay:** Solid hex borders indicate corridors backed by a nearby live OpenAQ monitor; dashed/hatched cells indicate `MODEL_ESTIMATE (~45 km grid)` fallback. Optional toggles draw the **snapped rectangular CAMS footprint** (`returned_lat ± 0.2°`, `returned_lon ± 0.2°`) separately from **H3 Res 4** scale-illustration outlines.
- **Click-to-Explain "Why Uber H3?" Section:** Fixed complete **Triangle (12 neighbors)**, **Square (8 neighbors)**, and **Hexagon (6 equidistant neighbors)** SVGs plus a **log-scale footprint ladder** comparing `H3 Res 8` (`~0.74 km²`), `H3 Res 7` (`~5.16 km²`), `H3 Res 4` (`~1,770 km²`, `scale_illustration_only`), and `CAMS 0.4° × 0.4°` (`~44.5 × 39.1 km ≈ 1,740 km²` near Delhi). Clicking any tile or scale row opens its rationale panel.
- **Interactive AWS Microservices Schematic:** Clicking any node displays a 4-field drawer (**Role**, **Why we chose it vs. alternative**, **Input → Output**, **If it fails**). Includes **`Simulate Replay`** lighting up the pipeline stage-by-stage and routing `"82ug"` back through unit coercion.
- **2×3 Core Features Matrix:** Interactive mini-demos covering decoupled confidence, honest `metric_basis`, commuter rules, quarantine diff, 3D Pareto scatter, and preset Athena SQL.
- **Unmistakable Action Highlighting (`ActionFeedback.tsx`):** Every button, toggle, layer switch, and async pipeline run uses distinct semantic states — **Idle** (crisp matte stone/ink), **Selected** (`2px #111315` border / inverted fill), **Running** (warm amber `#FDF5E6` / `#B87A14` + top `2px` progress bar + active stage glow), **Done** (forest green `#EAF4EF` / `#1F7A5A` flash + persistent inline summary strip), and **Error** (brick red `#F9EDEE` / `#8E2F3B` + retry cue).

### App Views
| Route | What It Shows |
|---|---|
| **`/advisor`** | `Walk / 2-Wheeler \| Car / Highway (2h)` toggle, Delhi road corridor selector, top **`GO / CAUTION / DELAY / AVOID`** road-readiness bar, three separated hairline blocks (**`POLLUTION (AQI)`** \| **`FOG (IMD VISIBILITY)`** \| **`DATA CONFIDENCE`**), explicit `metric_basis` tag, modifier flag chips, confidence-guarded **Alternate Delhi Roads (straight-line km)** with rejection codes + `low_confidence_fallbacks[]`, and a **24-hour Pollution & Fog outlook chart** (Recharts). |
| **`/map`** | Full dark cartographic H3 map (`Res 8` / `Res 7`, optional `Res 4` `scale_illustration_only` and separate rectangular `cams_grid_bounds`), `Station → Corridor` confidence edges, and straight-line alternate-road arc. |
| **`/pipeline`** | Live Bronze / Quarantine / DLQ / Silver / Gold counters, 6-stage microservice strip with sequential amber → green highlighting, **`Inject Chaos Batch`**, **`Fix Unit Parser & Replay`**, Step Functions run status/history, quarantine breakdown, and 3 allow-listed **Athena SQL** proof buttons (`QueryExecutionId`, `bytes_scanned`, columns, rows). |
| **`/explore`** *(optional)* | Additive global city-point AQI, IMD fog & weather lookup (`CITY_POINT_LOOKUP · NO_CURATED_CORRIDORS`) if deployed alongside `/cities/search` and `/explore`. |

---

## Microservices Architecture (AWS-Native Monorepo)

Separate Python 3.12 **AWS Lambda microservices** in one **AWS SAM** stack (`infra/template.yaml`, `20` CloudFormation resources, `5` outputs) with independent `CodeUri` folders, least-privilege IAM policies, and asynchronous handoffs via **SQS**, **S3**, and **Step Functions** — no synchronous Lambda-to-Lambda HTTP chains, no Databricks, no Spark/EMR, no Glue Spark ETL jobs, no RDS, and no LLMs.

```text
Amazon EventBridge (hourly schedule / manual trigger, toggleable via EnableSchedule)
        │
        ▼
[1] services/fetcher/    OpenAQ v3 (key + backup failover) + Open-Meteo AQ/Weather + fault batch
        │
        ▼
    Amazon SQS ──(maxReceiveCount = 3)──▶ SQS Dead-Letter Queue (poison pills)
        │
        ▼
[2] services/ingester/   Partial batch failures (ReportBatchItemFailures); raw + rejects
        ├── S3 bronze/source=<src>/dt=YYYY-MM-DD/run=<run_id>.jsonl
        └── S3 quarantine/reason=<CODE>/dt=YYYY-MM-DD/run=<run_id>.jsonl
        │
        ▼
AWS Step Functions (Standard ETL DAG · infra/statemachine.asl.json)
  ├── [3] services/cleaner/     Unit coercion (replay flag), SHA-256 event_id dedup,
  │                             late flag, CO unit check, CPCB metric_basis, H3 v4 (Res 7 / 8 / 4)
  │                             ──▶ S3 silver/observations/ (partitioned Parquet)
  ├── [4] services/scorer/      Independent confidence tiers, rule engine verdicts,
  │                             3D Pareto candidate ranking, 24h scans & DQ scorecard
  │                             ──▶ S3 gold/{assessments,reroutes,windows,dq_scorecard}/
  │                             ──▶ S3 gold/snapshot/latest.json
  └── [5] services/publisher/   Converts floats to Decimal; writes serving snapshots + run status
                                ──▶ Amazon DynamoDB (SnapshotTable + RunsTable)
        │
        ├──▶ AWS Glue Data Catalog (DDL + Hive partition projection) + Amazon Athena (preset SQL)
        ▼
[6] services/api/        HTTP API Gateway (DynamoDB reads + async triggers + preset Athena SQL)
        │
        ▼
frontend/                React + TypeScript + Vite + Tailwind + MapLibre + deck.gl (AWS Amplify)
```

| Service | Responsibility | Reads From | Writes To |
|---|---|---|---|
| **`services/fetcher/`** | Calls OpenAQ v3, Open-Meteo AQ/Weather, and optional fault injector | EventBridge / async API invoke | SQS (batches of 10) + `RunsTable` |
| **`services/ingester/`** | Validates schema/units; routes valid vs. invalid without sending schema rejects to DLQ | SQS (+ DLQ on transient S3 failure) | S3 `bronze/` & `quarantine/` |
| **`services/cleaner/`** | Optional replay coercion, `event_id` dedup, late lag, CO conversion, CPCB `metric_basis`, H3 v4 indexing | S3 `bronze/` (+ `quarantine/` on replay) | S3 `silver/observations/` Parquet |
| **`services/scorer/`** | Confidence tiering, rule-engine verdicts, confidence-guarded 3D Pareto ranking, 24h window scan, DQ scorecard | S3 `silver/` + `grounds.json` | S3 `gold/` Parquet + `snapshot/latest.json` |
| **`services/publisher/`** | Stores partitioned snapshot keys (`GROUND#`, `RECOMMEND#`, `GRAPH#`, `WINDOWS#`, `META#metrics`) and `SUCCEEDED` run status | S3 `gold/snapshot/latest.json` | DynamoDB (`SnapshotTable`, `RunsTable`) |
| **`services/api/`** | Serves REST endpoints over DynamoDB, triggers async ingest/replay, executes allow-listed Athena SQL | DynamoDB / Athena | HTTP JSON |
| **`shared/`** | Pure Python domain library (`models`, `schema_validator`, `cpcb_naqi`, `confidence_ranker`, `persona_rules`, `sources`) | Imported by services & `tests/` | — |

**Why DynamoDB + S3 Parquet (no RDS)?** DynamoDB (`PAY_PER_REQUEST`) serves low-latency dashboard reads with no VPC networking or migration overhead, while S3 Parquet + Glue Data Catalog (DDL only) + Athena provide real SQL analytics directly over historical lakehouse tables.

---

## Data Sources & Provenance Labels

Every API response and UI card exposes three separate metadata fields: `data_source_type`, `source_resolution_km`, and `metric_basis` (calculation method is kept distinct from data provenance).

| Tag | Source | Resolution / Quota | Notes |
|---|---|---|---|
| `LIVE` | [OpenAQ v3](https://docs.openaq.org/using-the-api/quick-start) (`api.openaq.org/v3`) | Ground station point; free `X-API-Key` (primary + backup failover on HTTP `401`/`403`/`429`) | Dynamically maps each station's `sensors[]` by parameter name and unit metadata (`parameters_id=2` for PM2.5); tight 24–48 h windows avoid `408` timeouts. Stale stations stay visibly tagged. |
| `MODEL_ESTIMATE` | [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (`domains=cams_global`) | **0.4° (~45 km), 3-hourly**, updated every 12 h; non-commercial free tier (under `10,000` calls/day) | Attribution required: *Open-Meteo.com (CC BY 4.0) & Copernicus CAMS.* Records snapped grid `returned_lat`/`returned_lon` separately from requested coordinates. |
| `MODEL_ESTIMATE` | [Open-Meteo Weather Forecast API](https://open-meteo.com/en/docs) | Global weather models (~9–11 km); non-commercial free tier | Provides `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `visibility` (meters), and WMO `weather_code` (`45` Fog / `48` Depositing rime fog) in UTC. |
| `SIMULATED_CURATED` | `data/grounds.json` + `frontend/src/data/roadCorridors.ts` | 12 illustrative Delhi NCR corridors | Corridor labels and amenity/road-comfort flags (`seating`, `flat_path`, `shade`, `road_buffer_m`, `has_pitch`, `lighting`) are curated fixtures. |
| `FAULT_INJECTION` | `generate_fault_batch()` in `shared/sources.py` | On-demand test batches | Injects duplicates, late pings (`-4h`), bad unit strings (`"82ug"`), negative values, missing coords, `us_epa` scale mismatches, and unrecognized CO units (`"kpa"`). |

---

## Methodology & Guardrails

### 1. H3 Resolution Honesty (`h3==4.5.1`, v4 API)
Uses v4 calls only: `h3.latlng_to_cell(lat, lng, res)`, `h3.cell_to_parent(cell, res)`, and `h3.cell_to_boundary(cell)`:
- **Res 8** (`~0.74 km²`, avg edge `~531 m`): road corridor hex visualization.
- **Res 7** (`~5.16 km²`, avg edge `~1.41 km`): local neighborhood grouping.
- **Res 4** (`~1,770 km²` average hexagon): **illustrative coarse-scale reference only (`res4_role: "scale_illustration_only"`) — not a CAMS grid boundary.** A `0.4° × 0.4°` CAMS lat/lon cell near Delhi (`~28.6°N`) is a rectangle roughly **`44.5 km × 39.1 km` (`~1,740 km²`)** with different shape and alignment from an H3 hexagon. The map renders snapped rectangular bounds (`cams_grid_bounds`: `returned_lat ± 0.2°`, `returned_lon ± 0.2°`) separately from optional H3 Res 4 outlines.

### 2. Data Confidence vs. Exposure & Road Verdict (Decoupled)
- `exposure_band` / road verdict and `confidence_tier` are returned as **separate fields**. A live station `0.4 km` away reading `PM2.5 = 260 µg/m³` renders as **`HIGH CONFIDENCE` + `SEVERE` / `AVOID_ROAD_NOW`**, not "safe."
- Multi-station blending uses:
  $$w(s \rightarrow g) = e^{-d_{\text{km}}/4.0} \cdot e^{-\text{age}_{\text{hr}}/3.0} \cdot \text{source\_tier} \cdot \text{completeness}$$
  (`source_tier`: `1.0` ground monitor / `0.45` CAMS; `completeness`: `1.0` eligible multi-pollutant station / `0.6` single-pollutant PM2.5) strictly as an uncalibrated heuristic weight (`is_calibrated_probability: false`).
- **Rule-based `confidence_tier`:**
  - `HIGH`: live monitor `<= 3.0 km`, age `<= 2.0 h`, PM2.5 present
  - `MEDIUM`: live monitor `<= 8.0 km` & age `<= 6.0 h`, or live + CAMS blend
  - `LOW`: monitor beyond `8.0 km` or older than `6.0 h`, or CAMS-only fallback
  - `INSUFFICIENT_DATA`: missing required readings or stale past cutoff (`> 24.0 h`)

### 3. Candidate Ranking, Confidence Guard & Deterministic Tie-Breaking (No Dijkstra)
Across 12 corridors, straight-line shortest-path graphs add complexity without road-network intersection or turn costs. Instead, `shared/confidence_ranker.py` runs:
1. **Hard filters** emitting explicit rejection codes (with road-specific UI labels shown in parentheses):
   - `INSUFFICIENT_DATA` (excluded before Pareto pruning)
   - `EXCEEDS_MAX_KM`
   - `NO_ELDER_SEATING` (UI: `NO_SAFE_PULLOVER`)
   - `UNEVEN_SURFACE` (UI: `ROUGH_ROAD_OR_SHOULDER`)
   - `NO_PITCH` (UI: `RESTRICTED_LANE_INFO`)
   - `NO_LIGHTING` (UI: `LOW_STREET_LIGHTING`)
   - `NOT_BETTER_BY_MARGIN` (avoids suggesting a switch unless exposure improves by at least 1 full CPCB band or meaningful PM2.5 drop)
   - `LOW_CONFIDENCE_CANDIDATE` (prevents a `LOW`-confidence option from beating a `HIGH`/`MEDIUM`-confidence corridor just because its modeled exposure band looks lower; `LOW`-confidence options move to `low_confidence_fallbacks[]` and enter the primary slot only when zero `HIGH`/`MEDIUM` candidates qualify, tagged `LOW_CONFIDENCE_FALLBACK`)
2. **3D Pareto pruning** within each confidence pool across `(exposure_band_rank, confidence_tier_rank, straight_line_km)` (lower is better on each axis; `B` dominates `A` only if `B <= A` on all 3 axes and strictly `<` on at least 1).
3. **Deterministic 7-key lexicographic tie-breaker** (identical input produces identical order on every run):
   1. `confidence_group_rank` (`0` = `HIGH`/`MEDIUM`, `1` = `LOW