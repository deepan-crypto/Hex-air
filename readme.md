# HexLane

**AWS-native serverless microservices, Uber H3 geospatial lakehouse, and winter road-readiness advisor for Delhi NCR — answering one practical question: *"Can I take this road right now given winter fog and pollution?"***

> *AWS stack Region: `ap-south-1`*  
> **Live App:** `<AMPLIFY_URL>` · **API:** `<API_GATEWAY_URL>` · **Demo (<3 min):** `<YOUTUBE_URL>`

---
## Problem Statement

Every winter in Delhi NCR, commuters face a simple, everyday question before leaving home:

> **"Can I take this road right now given winter fog and pollution?"**

Most AQI apps only give a single number for an entire city or neighborhood. In practice, that leaves five common gaps:

1. **AQI alone does not show fog:** Air-quality numbers measure pollution particles and gases, not visibility. On a cold morning, a road can look manageable on an AQI chart while dense fog cuts visibility to under 200 meters.
2. **Stale or distant data looks the same as live readings:** A monitor that stopped updating hours ago—or sits several kilometers away—is often shown with the same bold color as a fresh station nearby.
3. **Wide forecast grids look misleadingly exact:** Global air-quality forecasts cover broad areas (~45 km across). Displaying them as sharp street-level pins implies precision the data does not actually have.
4. **Warnings rarely suggest a next step:** Seeing a red badge tells people conditions are poor, but not whether they should delay the trip, check a nearby corridor, or expect better air a few hours later.
5. **Real-world data feeds are messy:** Public monitoring APIs regularly send delayed readings, missing coordinates, broken text units (like `"82ug"`), or mixed international AQI scales. Without strict checks, bad rows either crash the pipeline or quietly distort averages.

---

## Why Our Solution

**HexLane** turns live air-quality and weather feeds into a plain, explainable road-readiness decision—**Go**, **Caution**, **Delay**, or **Avoid**—for 12 curated Delhi NCR road corridors.

| What You Usually Get | What HexLane Does Differently |
|---|---|
| One AQI number for a whole area | Combines **pollution (CPCB / WHO benchmarks)** and **fog (IMD visibility tiers)** separately in one clear verdict |
| No hint if a reading is fresh or guessed | Shows **Data Confidence** independently from **Hazard Level**, and flags modeled **~45 km** estimates clearly |
| Same alert for everyone | Adjusts checks for **Walk / 2-Wheeler** (current hour, up to 3 km) vs. **Car / Highway** (2-hour window peak, up to 10 km) |
| Red warning with no workaround | Ranks nearby **alternate road corridors** (with clear reasons when options are skipped) and highlights **better upcoming 24-hour windows** |
| Broken feeds break charts or skew numbers | Sets aside bad inputs (like `"82ug"` or mismatched US EPA scales) into **S3 Quarantine** and lets you **fix and replay** cleanly |

### Built to Be Practical, Honest, and Reliable

- **Fog and pollution stay separate:** Because AQI cannot measure fog on its own, HexLane pulls pollution from OpenAQ v3 ground stations and Open-Meteo's CAMS model, while pulling visibility, humidity, and fog weather codes separately from Open-Meteo Weather. Both signals appear side by side so you can see *why* a road is flagged.
- **High confidence does not mean clean air:** A fresh sensor right beside a corridor reading very poor pollution shows **High Confidence + Avoid**—reliable data is not mistaken for a safe trip.
- **Fair spatial comparisons with Uber H3:** Dividing the region into equal-area hexagons avoids the diagonal distance distortion of square grids. Coarse H3 reference rings are labeled as visual scale guides only, kept distinct from the rectangular ~45 km CAMS forecast cell.
- **Transparent rules, no black box:** Verdicts follow published CPCB pollution bands, WHO PM2.5 references, and IMD visibility thresholds, alongside readable flags (like low wind, rising 3-hour trend, or dense fog) instead of hidden formulas or LLM guesses.
- **Cloud-native and fault-tolerant:** Six lightweight AWS Lambda microservices handle fetching, validation, cleaning, scoring, storage (DynamoDB + S3 Parquet), and serving (API Gateway + Amplify). If one stage or external API stumbles, healthy layers keep running and bad messages land safely in a dead-letter queue or quarantine folder.

*Scope note: HexLane is a decision-support prototype using curated corridor metadata and straight-line distance estimates—not medical advice, official safety clearance, or live traffic navigation.*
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
   1. `confidence_group_rank` (`0` = `HIGH`/`MEDIUM`, `1` = `LOW` fallback)
   2. `exposure_band_rank` (`GOOD=0` → `SEVERE=5`)
   3. `confidence_tier_rank` (`HIGH=0` → `MEDIUM=1` → `LOW=2`)
   4. `straight_line_km` rounded to 2 decimals (ascending; labeled `distance_type: "straight_line_km"`, not live traffic travel time)
   5. `pm25_value` (ascending; missing sorts last)
   6. `last_updated_age_min` (ascending; fresher reading wins)
   7. `ground_id` (ascending string tie-breaker)

### 4. Calculation Basis (`metric_basis`) & CPCB NAQI Breakpoints (`CUPS/82/2014-15`)

Calculation method is strictly separated from data provenance so modeled values are never labeled as official station AQI:

| `metric_basis` | When Emitted |
|---|---|
| `CPCB_NAQI_STATION_BASED` | Eligible **ground-monitor** observations (`LIVE`) satisfy the pollutant and averaging-period completeness gate (`>= 3` pollutants including `PM2.5` or `PM10`, and `>= 16` hourly observations for 24-hour pollutants; `>= 6` valid hours for 8-hour `CO`/`O₃`). |
| `CPCB_BREAKPOINT_MODEL_ESTIMATE` | CPCB breakpoint equations are applied to **modeled CAMS estimates** (`MODEL_ESTIMATE`). Global CAMS data is 3-hourly (8 steps per 24 h) and is never labeled as station-based official AQI. |
| `HOURLY_PM25_PROXY` | Only a single-hour or snapshot `PM2.5` value is available (insufficient history for a 24-hour average). |

Formula: continuous piecewise linear interpolation:
$$I_p = \frac{I_{\text{HI}} - I_{\text{LO}}}{B_{\text{HI}} - B_{\text{LO}}}(C_p - B_{\text{LO}}) + I_{\text{LO}}$$
with `overall_aqi = max(sub_indices)` (reported AQI capped at `500`; `raw_uncapped_sub_index` retained per pollutant for auditability).

**Printed CPCB table (`CUPS/82/2014-15`) vs. implementation boundaries:** Printed tables list integer endpoints on most rows (e.g., `0–30`, `31–60`) and repeated endpoints on a few rows (`CO`, `Pb`, `NH₃`). In code (`shared/cpcb_naqi.py`), **continuous adjacent float breakpoints** (`0–30`, `30–60`, `60–90`, etc.) prevent fractional readings like `30.4` or `1.05` from dropping between bands.

| Pollutant | Avg Window | Good (`0–50`) | Satisfactory (`51–100`) | Moderate (`101–200`) | Poor (`201–300`) | Very Poor (`301–400`) | Severe (`401–500`) |
|---|---|---|---|---|---|---|---|
| **PM2.5** (µg/m³) | 24 h | 0–30 | 31–60 | 61–90 | 91–120 | 121–250 | above 250 |
| **PM10** (µg/m³) | 24 h | 0–50 | 51–100 | 101–250 | 251–350 | 351–430 | above 430 |
| **NO₂** (µg/m³) | 24 h | 0–40 | 41–80 | 81–180 | 181–280 | 281–400 | above 400 |
| **SO₂** (µg/m³) | 24 h | 0–40 | 41–80 | 81–380 | 381–800 | 801–1600 | above 1600 |
| **CO** (**mg/m³**) | 8 h | 0–1.0 | 1.1–2.0 | 2.1–10 | 10–17 | 17–34 | above 34 |
| **O₃** (µg/m³) | 8 h* | 0–50 | 51–100 | 101–168 | 169–208 | 209–748* | above 748* |
| **NH₃** (µg/m³) | 24 h | 0–200 | 201–400 | 401–800 | 801–1200 | 1200–1800 | above 1800 |
| **Pb** (µg/m³) | 24 h | 0–0.5 | 0.5–1.0 | 1.1–2.0 | 2.1–3.0 | 3.1–3.5 | above 3.5 |

- **`O₃*` averaging rule:** In CPCB `CUPS/82/2014-15`, ozone values in `209–748` and above `748 µg/m³` switch to **1-hour monitoring** (`o3_avg_window: "1h"`) rather than 8-hour averaging.
- **Severe upper-band extrapolation:** Printed CPCB tables leave Severe upper endpoints open-ended (`250+`, `430+`, etc.); extrapolation ceilings are isolated in one explicit top-level `SEVERE_UPPER_EXTRAPOLATION` config dict in `shared/cpcb_naqi.py` (reported value capped at `500`, `raw_uncapped_sub_index` preserved).
- **CO & gas unit conversion (strict metadata inspection):** Open-Meteo returns `carbon_monoxide` in `µg/m³` (divide by `1000.0` → `mg/m³`). For OpenAQ v3, `shared/schema_validator.py` inspects explicit `parameter.units` metadata: `mg/m³` passes through, `µg/m³` divides by `1000.0`, `ppm`/`ppb` convert via standard-state molar volume (`24.45 L/mol` at 25°C, 1 atm), and missing/unrecognized units quarantine as `BAD_UNIT_FORMAT`.
- **Completeness gate:** `CPCB_NAQI_STATION_BASED` requires `LIVE` ground-monitor series with `>= 3` pollutants (including `PM2.5` or `PM10`) and `>= 16` hourly rows for 24-hour pollutants (plus `>= 6` of 8 valid hours for 8-hour `CO`/`O₃`). Otherwise emits `status: "INSUFFICIENT_FOR_NAQI"` with `overall_aqi: null` while exposing individual sub-indices or `HOURLY_PM25_PROXY`.
- **Scale isolation:** Rejects `us_epa` payloads via quarantine (`UNSUPPORTED_AQI_SCALE`) rather than mixing scales (US EPA `Good` ends at `9.0 µg/m³` PM2.5 since May 2024 vs. CPCB's `30 µg/m³`).
- **WHO benchmark:** Exposes `who_pm25_ratio = round(pm25 / 15.0, 2)` against the WHO 2021 24-hour guideline (`15 µg/m³`).

### 5. IMD Fog Tiers & Combined Pollution + Fog Road Readiness (`frontend/src/utils/roadReadiness.ts`)
Evaluates fog independently from AQI using Open-Meteo `visibility` (meters), `relative_humidity_2m`, and WMO `weather_code`:

| IMD Fog Tier | Horizontal Visibility (`m`) | Pigment |
|---|---|---|
| **`CLEAR`** | `>= 1,000 m` | `#1F7A5A` |
| **`SHALLOW_FOG`** | `500–999 m` | `#6E8F2E` |
| **`MODERATE_FOG`** | `200–499 m` | `#B87A14` |
| **`DENSE_FOG`** | `50–199 m` | `#8E2F3B` |
| **`VERY_DENSE_FOG`** | `< 50 m` | `#4E1A2C` |
| **`UNKNOWN`** | missing / null | `#7A828B` |

Additional fog flags: `WMO_FOG_45_48` (`weather_code` `45` Fog or `48` Depositing rime fog) and `HIGH_HUMIDITY_FOG_RISK` (`relative_humidity_2m >= 75` and `visibility < 1000`).

| Combined Road Verdict ("Can I Go?") | Rule Trigger (Zero Arbitrary Weights) |
|---|---|
| **`GO_LOW_HAZARD`** | `CLEAR` or `SHALLOW_FOG` (`>= 500 m`) **AND** `GOOD` or `SATISFACTORY` pollution |
| **`CAUTION_MASK_OR_SLOW`** | `MODERATE_FOG` (`200–499 m`) **OR** `MODERATE` pollution |
| **`DELAY_OR_REROUTE`** | `DENSE_FOG` (`50–199 m`) **OR** `POOR` pollution |
| **`AVOID_ROAD_NOW`** | `VERY_DENSE_FOG` (`< 50 m`) **OR** `VERY_POOR` / `SEVERE` pollution |
| **`INSUFFICIENT_DATA`** | Missing/stale pollution **AND** visibility inputs (never rendered green) |

### 6. Commuter Modes & Backend Rule Tiers (Zero Arbitrary Weights)
Uses published CPCB bands and India MoHFW vulnerable-group framing (Oct 2025 advisory) instead of invented decimal weights:

| UI Commuter Toggle | Backend Param | Evaluation Window | Default Radius |
|---|---|---|---|
| **`Walk / 2-Wheeler`** | `persona=elder` | Target hour + pullover/footpath comfort tags | `3.0 km` (`straight_line_km`) |
| **`Car / Highway (2h)`** | `persona=cricket` | Worst peak across full **2-hour window (`[t, t+1]`)** + lane/lighting tags | `10.0 km` (`straight_line_km`) |

- **Backend pollution verdicts (`shared/persona_rules.py`):** `GOOD` → `LOWER_EXPOSURE_WINDOW`, `SATISFACTORY` → `SHORT_LOW_EXERTION`, `MODERATE` → `SHIFT_TIME_OR_GROUND`, `POOR` / `VERY_POOR` / `SEVERE` → `AVOID_OUTDOOR_STRESS`, missing/stale → `INSUFFICIENT_DATA`.
- **Explicit modifier flag chips:** `WHO_4X_GAP` (`pm25 > 60`), `LOW_VISIBILITY_FOG` (`visibility < 1000`), `LOW_WIND_STAGNATION` (`wind_speed_10m < 5.0`), `RISING_3H_TREND`, `NO_SEATING_OR_UNEVEN`, `NO_PITCH_OR_LIGHTS`, `STALE_STATION_FALLBACK`, `CAMS_MODEL_GRID_45KM`, plus frontend fog tags `WMO_FOG_45_48` and `HIGH_HUMIDITY_FOG_RISK`.

---

## Quarantine & Idempotent Replay
Invalid events land in `S3 quarantine/reason=<CODE>/` without failing valid batch records or looping schema rejects into the SQS DLQ:
- `MISSING_EVENT_TS`
- `MISSING_COORDS`
- `OUT_OF_RANGE_COORDS`
- `NEGATIVE_CONCENTRATION`
- `BAD_UNIT_FORMAT` (e.g., `"82ug"` or unrecognized CO unit like `"kpa"`)
- `UNSUPPORTED_AQI_SCALE` (e.g., `us_epa`)
- `UNKNOWN_STATION`

Late-arrival tracking computes `lag_minutes = ingest_ts - event_ts` and flags `is_late_arrival = lag_minutes > 120`. Triggering `POST /pipeline/replay` with `{ "enable_unit_coercion": true }` re-reads immutable `bronze/` and recoverable `quarantine/` payloads, coerces `"82ug" → 82.0`, deduplicates on deterministic SHA-256 `event_id`, cleanly overwrites partitioned Silver/Gold Parquet, and keeps row counts identical across repeated runs.

---

## API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/grounds?persona=elder\|cricket` | 12 corridors with H3 (`res7`, `res8`, `res4_parent`, `res4_role`), `cams_grid_bounds`, polygon bounds, independent `exposure_band` & `confidence_tier`, `metric_basis`, flags, and provenance |
| `GET` | `/recommend?ground_id=<id>&persona=elder\|cricket&max_km=<n>` | Confidence-guarded 3D Pareto candidate rankings, `low_confidence_fallbacks[]`, rejection codes, deterministic tie-break metadata, and best 24h window |
| `GET` | `/graph/ground/{ground_id}` | `Station → H3 → Corridor` edges (`d_km`, `age_hr`, `source_tier`, `completeness`, `weight`, `is_calibrated_probability: false`) |
| `GET` | `/windows/{ground_id}?persona=elder\|cricket` | Next 24-hour hourly curve with `metric_basis`, pollution, and weather fields per slot |
| `GET` | `/pipeline/metrics` | Bronze / Quarantine / DLQ / Silver / Gold counts, `INSUFFICIENT_FOR_NAQI` count, recent Step Functions runs |
| `POST` | `/pipeline/ingest` | Invokes `fetcher` asynchronously into SQS (`{ "inject_faults": true }` adds labeled chaos records) |
| `POST` | `/pipeline/replay` | Starts Step Functions replay (`{ "enable_unit_coercion": true }`) returning `executionArn` |
| `GET` | `/pipeline/sql/{query_id}` | Runs allow-listed Athena SQL (`quarantine_breakdown`, `freshness_lag_p95`, `zone_exposure_rank`), returning `QueryExecutionId`, `bytes_scanned`, columns, rows (HTTP `400` otherwise) |
| `GET` | `/cities/search?q=<name>` *(optional)* | Geocoding autocomplete via Open-Meteo Geocoding API (if additive global lookup is deployed) |
| `GET` | `/explore?city=<name>&persona=elder\|cricket` *(optional)* | Point lookup for any city (`CITY_POINT_LOOKUP · NO_CURATED_CORRIDORS`) using OpenAQ v3 `coordinates` + `radius` (no `bbox`) and Open-Meteo CAMS/Weather |

*(No free-form SQL is accepted from clients.)*

---

## Repository Structure

```text
hexair/
├── data/
│   └── grounds.json                  # 12 curated SIMULATED_CURATED Delhi NCR slots
├── shared/                           # Pure Python domain library (AWS-free)
│   ├── __init__.py
│   ├── models.py                     # Typed enums & constants
│   ├── schema_validator.py           # Quarantine validation + CO unit check + replay coercion
│   ├── cpcb_naqi.py                  # Continuous breakpoints, SEVERE_UPPER_EXTRAPOLATION, metric_basis, O3 1h rule
│   ├── confidence_ranker.py          # H3 v4 indexing, cams_grid_bounds, 3D Pareto + 7-key sort
│   ├── persona_rules.py              # Rule tiers + 2h peak + flag chips + scan_24h_windows()
│   └── sources.py                    # OpenAQ v3 failover, Open-Meteo AQ & Weather, fault injector
├── layers/
│   └── shared_deps/                  # Linux x86_64 layer build (h3-4.5.1-cp312 + shared/ + data/)
│       ├── requirements.txt
│       ├── build_layer.py
│       └── Makefile
├── services/                         # 6 separate AWS Lambda microservices
│   ├── fetcher/                      # handler.py + requirements.txt
│   ├── ingester/                     # handler.py + requirements.txt
│   ├── cleaner/                      # handler.py + requirements.txt
│   ├── scorer/                       # handler.py + requirements.txt
│   ├── publisher/                    # handler.py + requirements.txt
│   └── api/                          # handler.py + requirements.txt
├── infra/
│   ├── template.yaml                 # Single AWS SAM template (20 resources, 5 outputs, ap-south-1)
│   └── statemachine.asl.json         # Step Functions DAG + Catch handler
├── tests/
│   ├── test_pipeline.py              # 15 core domain unit tests
│   └── test_services_smoke.py        # 3 mocked boto3 service + SAM/ASL smoke tests
├── frontend/                         # React + TypeScript + Vite + Tailwind + MapLibre + deck.gl + Recharts
│   └── src/
│       ├── data/roadCorridors.ts     # Maps 12 ground_id slots to Delhi NCR road corridors
│       ├── utils/roadReadiness.ts    # IMD fog tiers + combined Pollution/Fog verdict engine
│       └── components/ui/ActionFeedback.tsx  # Shared IDLE/SELECTED/RUNNING/DONE/ERROR pattern
└── .gitignore                        # Excludes .env, .aws-sam/, .venv/, __pycache__/, dist/, node_modules/
```

---

## Quick Start & Live Verification (WSL Ubuntu / Windows PowerShell)

### 1. Run Pure-Python Core & Smoke Tests
*(If Windows 11 Smart App Control blocks unsigned PyPI `.pyd` binaries locally, run pytest and SAM packaging inside **WSL Ubuntu** against `/mnt/d/Hex-Air`. Local tests passed **18/18** in WSL — 15 in `test_pipeline.py` + 3 in `test_services_smoke.py` — under Python 3.14.4; verify Python 3.12 compatibility when deploying to Lambda.)*

```bash
cd /mnt/d/Hex-Air
pytest -v
```

### 2. Verify OpenAQ Keys & `.env` Hygiene
Create `D:\Hex-Air\.env` (excluded by `.gitignore`; never commit keys):
```env
OPENAQ_API_KEY=your_primary_key
OPENAQ_API_KEY_BACKUP=your_backup_key
```
Confirm `.env` is ignored and both keys return HTTP `200`:
```bash
git status --short
set -a && eval "$(tr -d '\r' < .env)" && set +a
curl -sS -o /dev/null -w "Primary HTTP: %{http_code}\n" -H "X-API-Key: $OPENAQ_API_KEY" "[https://api.openaq.org/v3/locations?bbox=76.8,28.4,77.5,28.9&parameters_id=2&limit=5](https://api.openaq.org/v3/locations?bbox=76.8,28.4,77.5,28.9&parameters_id=2&limit=5)"
curl -sS -o /dev/null -w "Backup HTTP: %{http_code}\n" -H "X-API-Key: $OPENAQ_API_KEY_BACKUP" "[https://api.openaq.org/v3/locations?bbox=76.8,28.4,77.5,28.9&parameters_id=2&limit=5](https://api.openaq.org/v3/locations?bbox=76.8,28.4,77.5,28.9&parameters_id=2&limit=5)"
```

### 3. Deploy Microservices Stack (AWS SAM · `ap-south-1`)
Managed Parquet/Athena Lambda layer: `arn:aws:lambda:ap-south-1:336392948345:layer:AWSSDKPandas-Python312:33` (`awswrangler==3.19.0`, Python 3.12, `x86_64` — confirm version if deploying in another region).

```bash
sam validate --template-file infra/template.yaml --lint
sam build --template-file infra/template.yaml
sam deploy --stack-name hexair --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 \
  --parameter-overrides OpenAqApiKey="$OPENAQ_API_KEY" OpenAqApiKeyBackup="$OPENAQ_API_KEY_BACKUP"
```
Stack outputs: `ApiUrl`, `DataBucketName`, `StateMachineArn`, `IngestQueueUrl`, `DlqUrl`.

### 4. Smoke-Test Live AWS Pipeline
```bash
API_URL="https://YOUR_API_URL"
curl -sS -X POST "$API_URL/pipeline/ingest" -H "Content-Type: application/json" -d '{"inject_faults":true}'
sleep 15
curl -sS -X POST "$API_URL/pipeline/replay" -H "Content-Type: application/json" -d '{"enable_unit_coercion":true}'
sleep 20
curl -sS "$API_URL/grounds?persona=elder" | head -c 600
curl -sS "$API_URL/pipeline/sql/quarantine_breakdown"
```

### 5. Build & Host Frontend (AWS Amplify)
```powershell
cd frontend
npm install
$env:VITE_API_BASE_URL = "<ApiUrl_from_SAM_output>"
npm run build
```
Connect `frontend/` in **AWS Amplify** with `VITE_API_BASE_URL` set to the deployed API Gateway URL, then tighten the SAM `AllowedOrigin` parameter from `*` to your Amplify URL.

---

## Demo Walkthrough (<3 Minutes)
1. **0:00–0:25** — Landing page (`/`): *"Can you take this road in Delhi winter fog & pollution?"* Click 3D **H3 hexes** (solid live monitor vs. dashed `~45 km` CAMS fallback), click **Why H3?** / **AWS Architecture** nodes to show rationale drawers, click **Enter App →**.
2. **0:25–1:05** — `/advisor`: toggle `Walk / 2-Wheeler` ↔ `Car / Highway (2h)`, point out **`GO / CAUTION / DELAY / AVOID`**, separate **`POLLUTION`**, **`FOG (IMD visibility)`**, and **`CONFIDENCE`** blocks, `metric_basis` badge, modifier flag chips, and Pareto **Alternate Delhi Roads** with rejection codes.
3. **1:05–1:40** — `/map`: toggle rectangular `cams_grid_bounds` separately from optional **Res 4** scale outline; inspect `Station → Corridor` confidence edges + straight-line alternate arc.
4. **1:40–2:45** — `/pipeline` + **AWS Console**: inject chaos batch → open quarantined `"82ug"` JSON in **S3** → click **Fix Unit Parser & Replay** (amber → green stages) → show **Step Functions** DAG + DynamoDB item + idempotent counts → run preset **Athena SQL** showing real `QueryExecutionId` and `bytes_scanned`.

---

## Known Limitations
- **Regional forecast resolution:** Open-Meteo `cams_global` is ~`0.4° (~45 km)`, 3-hourly (updated every 12 h) — it cannot detect street-level tailpipe plumes or localized pocket fog banks.
- **Station NAQI vs. model estimate:** Only `LIVE` ground-monitor series passing the `>= 3`-pollutant and `>= 16`-hour gate emit `CPCB_NAQI_STATION_BASED`. Single-hour snapshots emit `HOURLY_PM25_PROXY`, and 3-hourly CAMS model series emit `CPCB_BREAKPOINT_MODEL_ESTIMATE`.
- **H3 Res 4 vs. CAMS footprint:** Res 4 hexagons illustrate coarse spatial scale only; they do not match the rectangular `0.4° × 0.4°` CAMS lat/lon grid alignment.
- **Fog vs. AQI:** AQI tracks particulate and gaseous pollution only; fog is determined separately from Open-Meteo visibility, humidity, and WMO weather codes (not live roadside CCTV cameras).
- **Curated road corridor tags:** Delhi corridor names, road-pullover, footpath, and lighting flags in `data/grounds.json` + `frontend/src/data/roadCorridors.ts` are curated fixtures rather than surveyed municipal GIS layers.
- **Uncalibrated blending heuristic:** Station blending weights (`exp(-d/4) * exp(-age/3)`) are transparent heuristics, not statistically cross-validated probabilities.
- **Straight-line distance:** Alternate corridor ranking uses `straight_line_km`, not live road traffic, closures, or turn-by-turn navigation time.

---

## AI Tools Disclosure
- `<List exact tools used — e.g., Gemini (architecture checks, CPCB/IMD/AWS/Open-Meteo documentation verification, README drafting), Claude Code (implementation, tests & frontend updates)>`

External libraries and data sources remain credited under their respective licenses (`h3`, `awswrangler`, MapLibre GL JS, deck.gl, Recharts, OpenAQ, Open-Meteo CC BY 4.0 / Copernicus CAMS).

## License
MIT License — see `LICENSE`.