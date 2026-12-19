# HexAir

**AWS-native serverless microservices, H3 geospatial lakehouse, and outdoor ground advisor — helping both older adults (`Elder`) and cricket teams (`Cricket`) choose lower-exposure grounds and better time windows in winter.**

> Built solo from scratch for **Winter Hacks (Dec 17–20, 2026)**.  
> **Live App:** `<AMPLIFY_URL>` · **API:** `<API_GATEWAY_URL>` · **Demo (<3 min):** `<URL>`

---

## Why HexAir

A single AQI badge hides the details that change whether going outdoors in winter makes sense:

1. **Sensor proximity & freshness:** A distant or hours-old monitor should not look identical to a nearby live station — and **high data confidence does not imply clean air**.
2. **AQI alone misses winter context:** Under India's CPCB scale, breathing discomfort for vulnerable adults can start in **Moderate (101–200)**, and the Satisfactory 24-hour PM2.5 cap (**60 µg/m³**) is **4× the WHO 2021 24-hour guideline (15 µg/m³)**. Fog, low wind stagnation, rising trends, seating/flat paths (for elders), and pitches/lighting/2-hour exertion windows (for cricket) matter too.
3. **Model grids are not street sensors:** Global air-quality forecasts sit on coarse grids (~45 km). HexAir keeps modeled values separate from official station-based AQI and shows that coarse scale directly on the map instead of implying false neighborhood precision.
4. **Warnings need a next step:** Instead of stopping at a red alert, HexAir filters and ranks nearby candidate grounds with explicit rejection codes, confidence guards, and better upcoming 24-hour windows.

> **Disclaimer:** HexAir is a decision-support prototype, not medical advice, an official public-safety service, or a guarantee that outdoor air is safe. Labels use *"Lower exposure window"* rather than *"safe,"* and individuals with heart or lung conditions should follow medical guidance and official CPCB/MoHFW advisories.

---

## User Experience

### Landing Page (`/`) — Visual First
- **Interactive 3D H3 Hexagonal Ground Map** (MapLibre GL JS + deck.gl `H3HexagonLayer`): click any hex cell to preview `Elder` vs. `Cricket` verdict, `exposure_band` separately from `confidence_tier`, `metric_basis`, and sensor freshness.
- **Resolution Honesty Overlay:** Solid hex borders indicate grounds supported by a nearby live OpenAQ monitor; dashed/muted cells indicate `MODEL_ESTIMATE (~45 km grid)` fallback. Optional overlays toggle the **snapped rectangular CAMS footprint** (`returned_lat ± 0.2°`, `returned_lon ± 0.2°`) separately from **H3 Res 4** scale-illustration outlines.
- **AWS Architecture Flow Strip:** Visual microservices diagram + three one-line cards (*Why H3*, *Why Medallion*, *Why Not Just AQI*), followed by **`Enter App →`**.

### App Views (3 Screens)
| Route | What It Shows |
|---|---|
| **`/advisor`** | `Elder \| Cricket` toggle, CPCB/MoHFW band verdict, explicit `metric_basis` tag, modifier flag chips (no hidden weights), **Next Best Ground** with rejection codes + `low_confidence_fallbacks`, and a 24-hour window chart (Recharts). |
| **`/map`** | Full H3 map (`Res 7` / `Res 8` + optional `Res 4` scale outline and separate rectangular `cams_grid_bounds`), `Station → Ground` confidence edges, and straight-line `Ground → Next Ground` suggestion arc. |
| **`/pipeline`** | Bronze / Quarantine / DLQ / Silver / Gold counts, **`Inject Chaos Batch`**, **`Fix Unit Parser & Replay`**, Step Functions run status, and 3 preset **Athena SQL** proof buttons (`QueryExecutionId`, `bytes_scanned`, rows). |

---

## Microservices Architecture (AWS-Native Monorepo)

Separate Python 3.12 **AWS Lambda microservices** in one **AWS SAM** stack (`infra/template.yaml`) with independent `CodeUri` folders, least-privilege IAM policies, and asynchronous handoffs via **SQS**, **S3**, and **Step Functions** — no synchronous Lambda-to-Lambda HTTP chains, no Databricks, no Spark/EMR, and no LLMs.

```text
Amazon EventBridge (hourly schedule / manual trigger)
        │
        ▼
[1] services/fetcher/    OpenAQ v3 (key + backup failover) + Open-Meteo + fault batch
        │
        ▼
    Amazon SQS ──(maxReceiveCount = 3)──▶ SQS Dead-Letter Queue (poison pills)
        │
        ▼
[2] services/ingester/   Partial batch failures; raw immutable + schema rejects
        ├── S3 bronze/source=<src>/dt=YYYY-MM-DD/*.jsonl
        └── S3 quarantine/reason=<CODE>/*.jsonl
        │
        ▼
AWS Step Functions (Standard ETL DAG)
  ├── [3] services/cleaner/     Unit coercion (replay flag), dedup, late flag,
  │                             CO unit check, CPCB metric_basis, H3 v4 (Res 7 / 8 / 4)
  │                             ──▶ S3 silver/observations/ (partitioned Parquet)
  ├── [4] services/scorer/      Independent confidence tiers, Elder & Cricket
  │                             rule verdicts, 3D Pareto ranking & 24h windows
  │                             ──▶ S3 gold/{assessments,reroutes,windows,dq_scorecard}/
  └── [5] services/publisher/   Writes fast read snapshots + run metrics
                                ──▶ Amazon DynamoDB
        │
        ├──▶ AWS Glue Data Catalog (DDL only) + Amazon Athena (preset SQL proof)
        ▼
[6] services/api/        HTTP API Gateway (DynamoDB reads + triggers + preset SQL)
        │
        ▼
frontend/                React + TypeScript + Vite + Tailwind + MapLibre + deck.gl (AWS Amplify)
```

| Service | Responsibility | Reads From | Writes To |
|---|---|---|---|
| **`services/fetcher/`** | Calls OpenAQ v3, Open-Meteo AQ/Weather, and optional fault injector | EventBridge / API trigger | SQS |
| **`services/ingester/`** | Validates schema/units, separates raw vs. invalid records | SQS (+ DLQ) | S3 `bronze/` & `quarantine/` |
| **`services/cleaner/`** | Optional replay coercion, `event_id` dedup, late lag, CO conversion, CPCB `metric_basis`, H3 v4 indexing | S3 `bronze/` & `quarantine/` | S3 `silver/` Parquet |
| **`services/scorer/`** | Confidence tiering, Elder/Cricket rule engine, confidence-guarded 3D Pareto ranking, 24h scan | S3 `silver/` | S3 `gold/` Parquet |
| **`services/publisher/`** | Stores latest served JSON snapshot and run metadata | S3 `gold/` | DynamoDB |
| **`services/api/`** | Serves REST endpoints, starts ingest/replay, runs allow-listed Athena SQL | DynamoDB / Athena | HTTP JSON |
| **`shared/`** | Pure Python domain library (`cpcb_naqi`, `schema_validator`, `confidence_ranker`, `persona_rules`) | Imported by services & `tests/` | — |

**Why DynamoDB + S3 Parquet (no RDS)?** DynamoDB serves low-latency dashboard reads with pay-per-request pricing and no VPC overhead, while S3 Parquet + Glue Data Catalog + Athena provide SQL analytics over historical lakehouse tables.

---

## Data Sources & Provenance Labels

Every API response and UI card exposes three separate metadata fields: `data_source_type`, `source_resolution_km`, and `metric_basis` (calculation method is tracked separately from data provenance).

| Tag | Source | Resolution / Quota | Notes |
|---|---|---|---|
| `LIVE` | [OpenAQ v3](https://docs.openaq.org/using-the-api/quick-start) (`api.openaq.org/v3`) | Ground station point; free `X-API-Key` (primary + backup failover on HTTP `401`/`403`/`429`) | Dynamically maps each station's `sensors[]` by parameter name and unit metadata; tight 24–48 h windows avoid `408` timeouts. Stale stations stay visibly tagged. |
| `MODEL_ESTIMATE` | [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (`domains=cams_global`) | **0.4° (~45 km), 3-hourly**, updated every 12 h; non-commercial free tier (under `10,000` calls/day) | Attribution required: *Open-Meteo.com (CC BY 4.0) & Copernicus CAMS.* Records snapped grid lat/lon separately from requested coords. |
| `MODEL_ESTIMATE` | [Open-Meteo Weather Forecast API](https://open-meteo.com/en/docs) | Global weather models (~9–11 km); non-commercial free tier | Provides `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `visibility`, `weather_code` (UTC). |
| `SIMULATED_CURATED` | `data/grounds.json` | 12 illustrative Delhi NCR grounds | Amenity flags (`seating`, `flat_path`, `shade`, `road_buffer_m`, `has_pitch`, `lighting`) are curated fixtures. |
| `FAULT_INJECTION` | Built-in producer in `services/fetcher/` | On-demand test batches | Injects duplicates, late pings (`-4h`), bad strings (`"82ug"`), negative values, missing coords, and `us_epa` scale mismatches. |

---

## Methodology & Guardrails

### 1. H3 Resolution Honesty (`h3==4.5.1`, v4 API)
Uses `h3.latlng_to_cell(lat, lng, res)`, `h3.cell_to_parent(cell, res)`, and `h3.cell_to_boundary(cell)`:
- **Res 8** (`~0.74 km²`, avg edge `~531 m`): ground hex visualization.
- **Res 7** (`~5.16 km²`, avg edge `~1.41 km`): local neighborhood grouping.
- **Res 4** (`~1,770 km²` average hexagon): **illustrative coarse-scale reference only (`res4_role: "scale_illustration_only"`) — not a CAMS grid boundary.** A `0.4° × 0.4°` CAMS lat/lon cell near Delhi (~28.6°N) is a rectangle roughly `44.5 km × 39.1 km` (`~1,740 km²`) with different shape and alignment from an H3 hexagon. When displaying model coverage, the map draws the snapped rectangular bounds (`cams_grid_bounds`: `returned_lat ± 0.2°`, `returned_lon ± 0.2°`) separately from optional H3 Res 4 scale outlines.

### 2. Data Confidence vs. Air Quality (Decoupled)
- `exposure_band` and `confidence_tier` are returned as **two separate fields** (a live station `0.4 km` away reading `PM2.5 = 260 µg/m³` renders as **`HIGH CONFIDENCE` + `SEVERE`**, not "safe").
- Multi-station blending uses `w = exp(-d_km / 4.0) * exp(-age_hr / 3.0) * source_tier * completeness` (`source_tier`: `1.0` monitor / `0.45` CAMS; `completeness`: `1.0` eligible multi-pollutant station / `0.6` single-pollutant PM2.5) strictly as an uncalibrated heuristic weight (`is_calibrated_probability: false`).
- **Rule-based `confidence_tier`:**
  - `HIGH`: live station `≤ 3 km`, age `≤ 2 h`, PM2.5 present
  - `MEDIUM`: live station `≤ 8 km` & age `≤ 6 h`, or live + CAMS blend
  - `LOW`: station beyond `8 km` or older than `6 h`, or CAMS-only fallback
  - `INSUFFICIENT_DATA`: missing required readings or stale past cutoff (older than `24 h`)

### 3. Candidate Ranking, Confidence Guard & Deterministic Tie-Breaking (No Dijkstra)
Across ~12 grounds, straight-line shortest-path graphs add complexity without road-network turn costs. Instead, `shared/confidence_ranker.py` runs:
1. **Hard filters** emitting explicit rejection codes:
   - `INSUFFICIENT_DATA` (excluded before ranking)
   - `EXCEEDS_MAX_KM`, `NO_ELDER_SEATING`, `UNEVEN_SURFACE`, `NO_PITCH`, `NO_LIGHTING`
   - `NOT_BETTER_BY_MARGIN` (avoids recommending a switch without a meaningful exposure improvement, e.g., at least 1 better CPCB band)
   - `LOW_CONFIDENCE_CANDIDATE` (prevents a `LOW`-confidence option from beating a `HIGH`/`MEDIUM`-confidence ground just because its modeled exposure band looks lower; `LOW`-confidence options go into `low_confidence_fallbacks[]` when reliable candidates exist, and only enter the primary recommendation slot if zero `HIGH`/`MEDIUM` candidates qualify — tagged `LOW_CONFIDENCE_FALLBACK`)
2. **3D Pareto pruning** within the eligible candidate pool across `(exposure_band_rank, confidence_tier_rank, straight_line_km)` (lower is better on each axis). Candidate `B` dominates `A` only if `B` is at least as good on all three axes and strictly better on at least one — so a `LOW`-confidence candidate cannot dominate a `HIGH`/`MEDIUM`-confidence candidate.
3. **Deterministic lexicographic tie-breaker** (identical input yields identical ordering every run):
   1. `confidence_group_rank` (`0` = `HIGH`/`MEDIUM`, `1` = `LOW` fallback)
   2. `exposure_band_rank` (`Good=0` → `Severe=5`)
   3. `confidence_tier_rank` (`HIGH=0` → `MEDIUM=1` → `LOW=2`)
   4. `straight_line_km` rounded to 2 decimals (ascending; labeled `distance_type: "straight_line_km"`, not road travel time)
   5. `pm25_value` (ascending, missing sorts last)
   6. `last_updated_age_min` (ascending, fresher reading wins)
   7. `ground_id` (ascending string tie-breaker)

### 4. Calculation Basis (`metric_basis`) & CPCB NAQI Breakpoints (`CUPS/82/2014-15`)

Calculation method is strictly separated from data provenance so modeled values are not labeled as official station AQI:

| `metric_basis` | When Emitted |
|---|---|
| `CPCB_NAQI_STATION_BASED` | Eligible **ground-monitor** observations (`LIVE`) satisfy the pollutant and averaging-period completeness gate (`≥ 3` pollutants including `PM2.5` or `PM10`, and `≥ 16` hourly observations for 24-hour pollutants). |
| `CPCB_BREAKPOINT_MODEL_ESTIMATE` | CPCB breakpoint equations are applied to **modeled CAMS estimates** (`MODEL_ESTIMATE`). Global CAMS data is 3-hourly (8 steps per 24 h) and is not labeled as station-based official AQI. |
| `HOURLY_PM25_PROXY` | Only a single-hour or snapshot `PM2.5` value is available (insufficient history for a 24-hour average). |

Formula: continuous piecewise linear interpolation $I_p = \frac{I_{HI} - I_{LO}}{B_{HI} - B_{LO}}(C_p - B_{LO}) + I_{LO}$ with `overall_aqi = max(sub_indices)` (final reported value capped at `500`; `raw_uncapped_sub_index` logged separately per pollutant for auditability).

**Printed CPCB table (`CUPS/82/2014-15`) vs. implementation boundaries:** CPCB's printed table lists integer endpoints for most rows (e.g., `0–30`, `31–60`) and repeated endpoints on a few rows (`CO`, `Pb`, `NH₃`). In code, **continuous adjacent breakpoints** (`0–30`, `30–60`, `60–90`, etc.) prevent fractional concentrations like `30.4` or `1.05` from dropping between bands.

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

- **`O₃*` averaging rule:** In CPCB `CUPS/82/2014-15`, ozone values in the `209–748` and above `748` µg/m³ bands switch to **1-hour monitoring** (`o3_avg_window: "1h"`) rather than 8-hour averaging.
- **Severe upper-band extrapolation:** Printed CPCB tables leave Severe upper endpoints open-ended (`250+`, `430+`, etc.); exact upper-band capping slopes are kept in one explicit config dict matching CPCB's technical calculator sheet (reporting capped at `500`, raw uncapped sub-index retained).
- **CO & gas unit conversion:** Open-Meteo returns `carbon_monoxide` in `µg/m³` — divide by `1000.0` to obtain `mg/m³`. For OpenAQ v3, inspect each sensor's `parameter.units` metadata explicitly: pass through `mg/m³`, divide `µg/m³` by `1000.0`, convert `ppm`/`ppb` only with a documented standard-state factor (25°C, 1 atm), or quarantine unrecognized units (`BAD_UNIT_FORMAT`).
- **Completeness gate:** `CPCB_NAQI_STATION_BASED` is emitted only from `LIVE` ground-monitor series with `≥ 3` pollutants (including `PM2.5` or `PM10`) and `≥ 16` hourly rows per 24-hour pollutant (plus an explicit 8-hour window check for `CO`/`O₃`, flagging `≥ 6` of 8 valid hours if configured). Otherwise emit `status: "INSUFFICIENT_FOR_NAQI"` with `overall_aqi: null` while exposing individual sub-indices or `HOURLY_PM25_PROXY`.
- **Scale isolation:** Rejects `us_epa` payloads via quarantine (`UNSUPPORTED_AQI_SCALE`) rather than mixing scales (US EPA `Good` ends at `9.0 µg/m³` PM2.5 since May 2024 vs. CPCB's `30 µg/m³`).
- **WHO benchmark:** Exposes `who_pm25_ratio = round(pm25 / 15.0, 2)` against the WHO 2021 24-hour guideline (`15 µg/m³`).

### 5. Elder & Cricket Rule Tiers (Zero Arbitrary Weights)
Uses published CPCB bands and India MoHFW vulnerable-group framing (Oct 2025 advisory) instead of invented decimal weights:
- **`elder`** (default `max_km = 3.0`): target hour — `Good` → `LOWER_EXPOSURE_WINDOW`, `Satisfactory` → `SHORT_LOW_EXERTION`, `Moderate` → `SHIFT_TIME_OR_GROUND`, `Poor+` → `AVOID_OUTDOOR_STRESS`.
- **`cricket`** (default `max_km = 10.0`): evaluates the **peak across the full 2-hour practice window** (`[t, t+1]`) plus `has_pitch` / `lighting` eligibility.
- **Explicit modifier chips:** `WHO_4X_GAP`, `LOW_VISIBILITY_FOG`, `LOW_WIND_STAGNATION`, `RISING_3H_TREND`, `NO_SEATING_OR_UNEVEN`, `NO_PITCH_OR_LIGHTS`, `STALE_STATION_FALLBACK`, `CAMS_MODEL_GRID_45KM`. Missing/stale inputs return `INSUFFICIENT_DATA`.

---

## Quarantine & Idempotent Replay
Invalid events land in `S3 quarantine/reason=<CODE>/` without failing valid batch records:
`MISSING_EVENT_TS` · `MISSING_COORDS` · `OUT_OF_RANGE_COORDS` · `NEGATIVE_CONCENTRATION` · `BAD_UNIT_FORMAT` (e.g., `"82ug"` or unrecognized CO unit) · `UNSUPPORTED_AQI_SCALE` · `UNKNOWN_STATION`.

Triggering `POST /pipeline/replay` with `{ "enable_unit_coercion": true }` re-reads immutable `bronze/` and recoverable `quarantine/` files, coerces `"82ug" → 82.0`, deduplicates on deterministic `event_id`, rewrites partitioned Silver/Gold Parquet, and preserves identical row counts across repeated runs.

---

## API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/grounds?persona=elder\|cricket` | Grounds with H3 (`res7`, `res8`, `res4_parent`, `res4_role`), `cams_grid_bounds`, polygon bounds, independent `exposure_band` & `confidence_tier`, `metric_basis`, flags, and provenance |
| `GET` | `/recommend?ground_id=<id>&persona=elder\|cricket&max_km=<n>` | Confidence-guarded 3D Pareto candidate rankings, `low_confidence_fallbacks[]`, rejection codes, deterministic tie-break metadata, and best 24h window |
| `GET` | `/graph/ground/{ground_id}` | `Station → H3 → Ground` edges (`d_km`, `age_hr`, `source_tier`, `weight`, `is_calibrated_probability: false`) |
| `GET` | `/windows/{ground_id}?persona=elder\|cricket` | Next 24-hour hourly curve with `metric_basis` per slot |
| `GET` | `/pipeline/metrics` | Bronze / Quarantine / DLQ / Silver / Gold counts, `INSUFFICIENT_FOR_NAQI` count, recent Step Functions runs |
| `POST` | `/pipeline/ingest` | Runs `fetcher` into SQS (`{ "inject_faults": true }` adds labeled fault records) |
| `POST` | `/pipeline/replay` | Starts Step Functions replay (`{ "enable_unit_coercion": true }`) |
| `GET` | `/pipeline/sql/{query_id}` | Runs allow-listed Athena SQL (`quarantine_breakdown`, `freshness_lag_p95`, `zone_exposure_rank`), returning `QueryExecutionId`, `bytes_scanned`, columns, rows |

*(No free-form SQL is accepted from clients.)*

---

## Repository Structure

```text
hexair/
├── data/
│   └── grounds.json              # 12 curated SIMULATED_CURATED Delhi NCR grounds
├── shared/
│   ├── schema_validator.py       # Quarantine validation + CO unit check + replay coercion
│   ├── cpcb_naqi.py              # Continuous breakpoints, metric_basis split, O3 1h rule, gate
│   ├── confidence_ranker.py      # H3 v4 indexing, cams_grid_bounds, 3D Pareto + 7-key sort
│   └── persona_rules.py          # Elder & Cricket rule tiers + 2h peak + flag chips
├── services/
│   ├── fetcher/                  # EventBridge / manual -> OpenAQ v3 + Open-Meteo -> SQS
│   ├── ingester/                 # SQS + DLQ partial batch consumer -> S3 bronze/quarantine
│   ├── cleaner/                  # Step 1: dedup, late flag, NAQI basis, H3 -> S3 silver Parquet
│   ├── scorer/                   # Step 2: tiers, rules, Pareto rank -> S3 gold Parquet
│   ├── publisher/                # Step 3: Gold snapshot + metrics -> DynamoDB
│   └── api/                      # HTTP API Gateway handler + preset Athena SQL
├── infra/
│   ├── template.yaml             # Single AWS SAM template (ap-south-1)
│   └── statemachine.asl.json     # Step Functions workflow definition
├── tests/
│   └── test_pipeline.py          # pytest suite covering DQ, CPCB, CO, H3, ranking, idempotency
└── frontend/                     # React + TypeScript + Vite + Tailwind + MapLibre + deck.gl + Recharts
```

---

## Quick Start (Windows PowerShell)

### 1. Run Pure-Python Core Tests
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install h3==4.5.1 pytest
pytest -v
```
Tests verify quarantine codes (e.g., `"82ug"` and `us_epa`), unit-coercion replay recovery, CO unit conversion (`mg/m³` vs `µg/m³`), continuous float breakpoint interpolation (e.g., `30.4` µg/m³ and `1.05` mg/m³), CAMS series emitting `CPCB_BREAKPOINT_MODEL_ESTIMATE` (never `CPCB_NAQI_STATION_BASED`), `<3`-pollutant/`<16h` gating, `HIGH`-confidence + `SEVERE` decoupling, `LOW`-confidence fallback separation, deterministic 7-key tie-breaking, and double-run ETL idempotency.

### 2. Deploy Microservices Stack (AWS SAM · `ap-south-1`)
Managed Parquet/Athena Lambda layer: `arn:aws:lambda:ap-south-1:336392948345:layer:AWSSDKPandas-Python312:33` (`awswrangler` `3.19.0`, Python 3.12 — confirm version/architecture in your target region before deploying).

```powershell
$env:AWS_REGION = "ap-south-1"
$env:OPENAQ_API_KEY = "<PRIMARY_OPENAQ_KEY>"
$env:OPENAQ_API_KEY_BACKUP = "<BACKUP_OPENAQ_KEY>"

sam build --template-file infra/template.yaml
sam deploy --guided --stack-name hexair --region ap-south-1 --capabilities CAPABILITY_IAM
```
Store API keys in `NoEcho` SAM parameters or environment variables (do not commit them to Git), and list `.env`, `.aws-sam/`, `.venv/`, and `__pycache__/` in `.gitignore`.

### 3. Run / Deploy Frontend
```powershell
cd frontend
npm install
$env:VITE_API_BASE_URL = "<ApiUrl_from_SAM_output>"
npm run dev
```
For hosting, connect `frontend/` in **AWS Amplify** with `VITE_API_BASE_URL` set to the deployed API Gateway URL.

---

## Demo Walkthrough (<3 Minutes)
1. **0:00–0:25** — Landing page (`/`): click 3D **H3 hexes** (solid live monitor vs. dashed `~45 km` CAMS fallback), view AWS microservices strip, click **Enter App →**.
2. **0:25–1:05** — `/advisor`: toggle `Elder` ↔ `Cricket`, show `HIGH CONFIDENCE` + `SEVERE` decoupling, `metric_basis` badge, modifier flag chips, and Pareto **Next Best Ground** with rejection codes + fallback separation.
3. **1:05–1:40** — `/map`: compare the snapped rectangular `cams_grid_bounds` against optional **Res 4** scale outlines, and inspect `Station → Ground` confidence edges + straight-line reroute arc.
4. **1:40–2:45** — `/pipeline` + AWS Console: inject fault batch → inspect quarantined `"82ug"` JSON in **S3** → click **Fix Unit Parser & Replay** → show **Step Functions** DAG + idempotent counts → execute preset **Athena SQL** showing `QueryExecutionId` and `bytes_scanned`.

---

## Known Limitations
- **Regional forecast resolution:** Open-Meteo `cams_global` is ~`0.4° (~45 km)`, 3-hourly — it cannot capture street-level traffic plumes.
- **Station NAQI vs. model estimate:** Only `LIVE` ground-monitor series passing the `≥ 3`-pollutant and `≥ 16`-hour gate emit `CPCB_NAQI_STATION_BASED`. Single-hour snapshots emit `HOURLY_PM25_PROXY`, and 3-hourly CAMS model series emit `CPCB_BREAKPOINT_MODEL_ESTIMATE`.
- **H3 Res 4 vs. CAMS footprint:** Res 4 hexagons illustrate coarse spatial scale only; they do not match the rectangular `0.4° × 0.4°` CAMS lat/lon grid alignment.
- **Curated ground amenities:** Seating, flat paths, shade, pitches, and lighting in `data/grounds.json` are simulated/curated rather than surveyed GIS datasets.
- **Uncalibrated blending heuristic:** Station blending weights (`exp(-d/4) * exp(-age/3)`) are transparent heuristics, not statistically cross-validated probabilities.
- **Straight-line distance:** Candidate ranking uses straight-line km, not live traffic or walking-route navigation.

---

## AI Tools Disclosure
- `<List tools used during development — e.g., Gemini (architecture checks, CPCB/AWS documentation verification, README drafting), Claude Code (implementation scaffolding and unit tests)>`

External libraries and data sources remain credited under their respective licenses (`h3`, `awswrangler`, MapLibre GL JS, deck.gl, Recharts, OpenAQ, Open-Meteo CC BY 4.0 / Copernicus CAMS).

## License
MIT License — see `LICENSE`.