# HexLane

**Delhi NCR winter road-readiness advisor built on AWS serverless microservices and Uber H3 — answering one practical question: *"Can I take this road right now given winter fog and pollution?"***

> Built solo from scratch for **Winter Hacks (Dec 17–20, 2026)**.  
> *AWS stack / repo ID: `hexair` · UI brand: **HexLane** · Region: `ap-south-1`*  
> **Live App:** `<AMPLIFY_URL>` · **API:** `<API_GATEWAY_URL>` · **Demo (<3 min):** `<YOUTUBE_URL>`

---

## What It Does

Checking one AQI number does not tell a commuter whether a Delhi winter road is workable right now. **HexLane** combines two separate signals over H3 hex corridors:

1. **Pollution / Smog Signal (AQI data):** Live OpenAQ v3 ground monitors (`LIVE`) plus Open-Meteo CAMS Global (`MODEL_ESTIMATE`, `0.4°` / `~45 km`, 3-hourly) run through India CPCB NAQI breakpoints and WHO 2021 PM2.5 (`15 µg/m³` 24 h) ratios.
2. **Fog / Visibility Signal (Weather data):** Open-Meteo hourly `visibility` (meters), `relative_humidity_2m`, and WMO `weather_code` (`45` = Fog, `48` = Depositing rime fog) mapped directly to **India Meteorological Department (IMD) fog tiers**:
   - **Clear:** `>= 1,000 m`
   - **Shallow Fog:** `500–999 m`
   - **Moderate Fog:** `200–499 m`
   - **Dense Fog:** `50–199 m`
   - **Very Dense Fog:** `< 50 m`
3. **Combined Road Verdict ("Can I Go?"):** Combines both checks transparently with zero arbitrary decimal weights — telling you to **Go (lower hazard)**, **Use caution / mask**, **Delay or take an alternate road**, or **Avoid right now** — plus showing the best upcoming 24-hour window and nearby Pareto-ranked alternate corridors.

*(Note: AQI alone does not compute fog. HexLane explicitly separates pollutant readings from meteorological visibility/fog data and merges them into one auditable road-readiness verdict.)*

> **Disclaimer:** HexLane is a decision-support prototype, not medical advice, traffic-safety clearance, or live navigation/accident routing. Always follow official IMD, CPCB, MoHFW, and Delhi Traffic Police advisories.

---

## Currently Implemented Scope: Delhi NCR Road Corridors

The frontend maps the 12 curated `SIMULATED_CURATED` Delhi NCR monitoring slots to real, fog- and congestion-prone Delhi road corridors (while leaving the AWS backend pipeline, DynamoDB schema, and API contracts unchanged):

- Outer Ring Road stretches (IIT Gate – Chirag Delhi, Vikaspuri – Peera Garhi, Nehru Place – Okhla, Majnu Ka Tila – Burari, Vasant Vihar – RK Puram)
- Ring Road (Sarai Kale Khan – Ashram)
- Barapullah Elevated Road (JLN Stadium)
- DND Corridor (Ashram Flyover – Noida Link)
- Mathura Road (Bhairon Marg)
- ITO Junction corridor
- S.P. Mukherjee Marg
- Old Yamuna Bridge – Shastri Park stretch

*(Optional: `/explore` provides global city-point AQI & weather lookup marked `NO_CURATED_CORRIDORS` if deployed.)*

---

## Commuter Profiles (UI Mapping Over Existing Pipeline Params)

| UI Mode | Underlying API Param | What It Evaluates | Default Radius |
|---|---|---|---|
| **Walk / 2-Wheeler** | `persona=elder` | Target hour exposure + footpath/rest comfort tags + immediate fog visibility | `3.0 km` (straight-line) |
| **Car / Highway (2h window)** | `persona=cricket` | Peak fog + pollution across the full 2-hour window (`[t, t+1]`) + lighting/open-road flags | `10.0 km` (straight-line) |

### Combined Road Verdict Rules (Zero Arbitrary Weights)

| Verdict Badge | Rule Trigger |
|---|---|
| **`GO_LOW_HAZARD`** | Clear/Shallow fog (`>= 500 m`) AND `GOOD` / `SATISFACTORY` pollution |
| **`CAUTION_MASK_OR_SLOW`** | Moderate fog (`200–499 m`) OR `MODERATE` pollution (breathing discomfort begins for vulnerable groups) |
| **`DELAY_OR_REROUTE`** | Dense fog (`50–199 m`) OR `POOR` pollution |
| **`AVOID_ROAD_NOW`** | Very dense fog (`< 50 m`) OR `VERY_POOR` / `SEVERE` pollution |
| **`INSUFFICIENT_DATA`** | Missing required pollution/visibility inputs or stale past cutoff (`> 24 h`) |

`confidence_tier` (`HIGH` / `MEDIUM` / `LOW` / `INSUFFICIENT_DATA`) is rendered **independently** of the road verdict — a fresh station `0.4 km` away showing `PM2.5 = 260 µg/m³` displays **`HIGH CONFIDENCE` + `AVOID_ROAD_NOW`**, never "safe."

---

## User Experience

- **Landing Page (`/`):** Hero headline asking *"Can I take this road right now?"*, interactive **3D H3 Delhi road corridor map** (MapLibre GL JS + deck.gl `H3HexagonLayer` with dashed CAMS `~45 km` fallback vs. solid live monitors), click-to-explain *"Why Uber H3?"* geometry cards (fixed Triangle/Square/Hexagon + log-scale ladder), animated AWS microservices schematic with click-to-inspect rationale drawers, and crisp `IDLE / RUNNING (amber) / DONE (green)` action highlights.
- **Road Advisor (`/advisor`):** Prominent **GO / CAUTION / DELAY / AVOID** stamp, split **Pollution (CPCB)** vs. **Fog (IMD Visibility)** breakdown, independent **Data Confidence**, modifier flag chips (`WHO_4X_GAP`, `DENSE_FOG`, `LOW_WIND_STAGNATION`, `RISING_3H_TREND`, `WMO_FOG_CODE_45/48`), 24-hour best-window chart (Recharts), and confidence-guarded **3D Pareto Alternate Roads** with explicit rejection codes.
- **Map & Graph (`/map`):** Toggleable H3 `Res 8` / `Res 7`, optional `Res 4` (`scale_illustration_only`), separate rectangular CAMS `0.4° × 0.4°` bounds, `Station → Corridor` confidence edges, and straight-line alternate-road arc.
- **Pipeline Control (`/pipeline`):** 6-stage microservice strip with sequential amber → green replay highlighting, **`Inject Chaos Batch`**, **`Fix Unit Parser & Replay`**, quarantine breakdown, and 3 allow-listed **Athena SQL** proof queries (`quarantine_breakdown`, `freshness_lag_p95`, `zone_exposure_rank`).

---

## AWS Serverless Architecture (Unchanged Core)

6 isolated Python 3.12 **AWS Lambda microservices** in one **AWS SAM** stack (`infra/template.yaml`) — no Databricks, no Spark/EMR, no RDS, no LLMs:

```text
EventBridge (hourly / manual)
  → [1] services/fetcher/      OpenAQ v3 + Open-Meteo AQ/Weather + fault batch → SQS (+ DLQ)
  → [2] services/ingester/     Partial batch failures → S3 bronze/ & quarantine/reason=<CODE>/
  → AWS Step Functions (Standard DAG)
      → [3] services/cleaner/   Optional replay coercion, dedup, CO unit check, CPCB basis, H3 v4 → S3 silver/ Parquet
      → [4] services/scorer/    Confidence tiers, rule engine, 3D Pareto reroutes, 24h scans → S3 gold/ Parquet
      → [5] services/publisher/ Writes serving snapshots + run metrics → DynamoDB
  → Glue Data Catalog (DDL only) + Athena (3 preset read-only SQL queries)
  → [6] services/api/          HTTP API Gateway → React + TypeScript + Vite (AWS Amplify)
```

---

## Data Sources & Calculation Honesty

| Tag | Source | Resolution / Notes |
|---|---|---|
| `LIVE` | [OpenAQ v3](https://docs.openaq.org/using-the-api/quick-start) | Ground monitoring stations (`X-API-Key` + backup failover). Dynamic `sensors[]` unit check. |
| `MODEL_ESTIMATE` | [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (`cams_global`) | `0.4° (~45 km)`, 3-hourly, updated every 12 h; non-commercial free tier (`< 10,000` calls/day). *CC BY 4.0 & Copernicus CAMS.* |
| `MODEL_ESTIMATE` | [Open-Meteo Weather Forecast API](https://open-meteo.com/en/docs) | Provides `temperature_2m`, `relative_humidity_2m`, `wind_speed_10m`, `visibility` (meters), `weather_code` (`45`/`48` fog). |
| `SIMULATED_CURATED` | `data/grounds.json` + `frontend/src/data/roadCorridors.ts` | 12 Delhi NCR road corridor labels and amenity/lighting tags. |
| `FAULT_INJECTION` | Built-in test generator | Produces `"82ug"`, `us_epa` scale mismatch, negative values, late pings, and duplicates. |

**Separate `metric_basis` labels:** `CPCB_NAQI_STATION_BASED` (only `LIVE` monitors meeting `>= 3` pollutants including PM2.5/PM10 and `>= 16 h` coverage), `CPCB_BREAKPOINT_MODEL_ESTIMATE` (CAMS model values), and `HOURLY_PM25_PROXY` (single-hour snapshots).

---

## Local Setup & Deploy (Windows PowerShell / WSL)

1. **Tests (WSL Ubuntu if Windows Smart App Control blocks `.pyd`):**
   ```bash
   pytest -v
   ```
2. **Backend Deploy (`ap-south-1`):**
   ```bash
   sam validate --template-file infra/template.yaml --lint
   sam build --template-file infra/template.yaml
   sam deploy --stack-name hexair --region ap-south-1 --capabilities CAPABILITY_IAM --resolve-s3 \
     --parameter-overrides OpenAqApiKey="$OPENAQ_API_KEY" OpenAqApiKeyBackup="$OPENAQ_API_KEY_BACKUP"
   ```
3. **Frontend Build & Amplify Hosting:**
   ```powershell
   cd frontend
   npm install
   $env:VITE_API_BASE_URL = "<ApiUrl_from_SAM_output>"
   npm run build
   ```

---

## Known Limitations
- **CAMS regional scale:** `0.4° (~45 km)` 3-hourly air-quality model estimates cannot detect street-level traffic plumes or micro-pocket fog banks.
- **Straight-line distance:** Alternate corridor ranking uses `straight_line_km`, not live Google Maps routing, closures, or travel time.
- **Curated road tags:** Corridor segments and footpath/lighting tags are curated prototype fixtures, not surveyed municipal GIS or live CCTV visibility feeds.
- **Fog vs. AQI:** AQI tracks particulate/gaseous pollution only; fog is determined separately from Open-Meteo visibility, humidity, and WMO weather codes.

## AI Tools Disclosure
- `<List exact AI tools used — e.g., Gemini (architecture checks, IMD/CPCB/Open-Meteo docs verification, README drafting), Claude Code (implementation & frontend updates)>`

External sources and libraries remain credited under their respective licenses (`h3`, `awswrangler`, MapLibre GL JS, deck.gl, Recharts, OpenAQ, Open-Meteo CC BY 4.0 / Copernicus CAMS).

## License
MIT License — see `LICENSE`.