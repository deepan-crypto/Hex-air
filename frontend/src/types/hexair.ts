export type Persona = 'elder' | 'cricket';

export type ExposureBand =
  | 'GOOD'
  | 'SATISFACTORY'
  | 'MODERATE'
  | 'POOR'
  | 'VERY_POOR'
  | 'SEVERE'
  | 'INSUFFICIENT_DATA';

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_DATA';

export type MetricBasis =
  | 'CPCB_NAQI_STATION_BASED'
  | 'CPCB_BREAKPOINT_MODEL_ESTIMATE'
  | 'HOURLY_PM25_PROXY'
  | 'INSUFFICIENT_FOR_NAQI';

export interface GroundAssessment {
  ground_id: string;
  name: string;
  lat: number;
  lon: number;
  seating: boolean;
  flat_path: boolean;
  shade: boolean;
  road_buffer_m: number;
  has_pitch: boolean;
  lighting: boolean;
  provenance: string;
  h3_res8: string;
  h3_res7: string;
  h3_res4_parent: string;
  res4_role: string;
  h3_boundary_res8?: [number, number][];
  h3_boundary_res7?: [number, number][];
  h3_boundary_res4?: [number, number][];
  persona: Persona;
  exposure_band: ExposureBand | null;
  target_hour_band?: ExposureBand | null;
  aqi: number | null;
  pm25: number | null;
  who_pm25_ratio: number | null;
  metric_basis: MetricBasis;
  confidence_tier: ConfidenceTier;
  confidence_reason: string;
  data_source_type: 'LIVE' | 'MODEL_ESTIMATE' | string;
  source_resolution_km: number;
  attribution: string;
  is_calibrated_probability: boolean;
  cams_grid_bounds?: [number, number, number, number] | null;
  nearest_station_km: number | null;
  freshest_age_hr: number | null;
  last_updated_age_min: number | null;
  verdict: string;
  flags: string[];
  advisory_note: string;
  visibility?: number | null;
  relative_humidity_2m?: number | null;
  weather_code?: number | null;
  best_window?: WindowSlot | null;
  updated_at?: string;
}

export interface RankedCandidate extends GroundAssessment {
  straight_line_km: number;
  distance_type: string;
  exposure_band_rank: number;
  confidence_tier_rank: number;
  guard_tag?: string;
}

export interface RejectedCandidate {
  ground_id: string;
  name: string;
  straight_line_km: number;
  distance_type: string;
  exposure_band: ExposureBand | null;
  confidence_tier: ConfidenceTier;
  rejection_codes: string[];
}

export interface RecommendResponse {
  origin_ground_id: string;
  persona: Persona;
  max_km: number;
  distance_type: string;
  fallback_promoted: boolean;
  tie_break_order?: string[];
  recommendations: RankedCandidate[];
  low_confidence_fallbacks: RankedCandidate[];
  rejected: RejectedCandidate[];
  best_window?: WindowSlot | null;
}

export interface ConfidenceEdge {
  station_id: string;
  station_name: string;
  data_source_type: string;
  d_km: number;
  age_hr: number;
  source_tier: number;
  completeness: number;
  weight: number;
  contribution_pct: number;
  pm25: number;
  is_calibrated_probability: boolean;
  returned_lat: number;
  returned_lon: number;
}

export interface GraphResponse {
  ground_id: string;
  ground_name: string;
  lat: number;
  lon: number;
  h3_res8: string;
  h3_res7: string;
  h3_res4_parent: string;
  res4_role: string;
  confidence_tier: ConfidenceTier;
  confidence_reason: string;
  data_source_type: string;
  source_resolution_km: number;
  attribution: string;
  is_calibrated_probability: boolean;
  blended_pm25: number | null;
  nearest_station_km: number | null;
  freshest_age_hr: number | null;
  cams_grid_bounds?: [number, number, number, number] | null;
  edges: ConfidenceEdge[];
}

export interface WindowSlot {
  hour_ts: string;
  metric_basis: MetricBasis;
  exposure_band: ExposureBand | null;
  target_hour_band?: ExposureBand | null;
  verdict: string;
  flags: string[];
  pm25: number | null;
  aqi: number | null;
  data_source_type: string;
  visibility?: number | null;
  relative_humidity_2m?: number | null;
  weather_code?: number | null;
}

export interface WindowsResponse {
  ground_id: string;
  persona: Persona;
  slots: WindowSlot[];
  best_window: WindowSlot | null;
}

export interface PipelineRunItem {
  run_id: string;
  status: string;
  trigger?: string;
  enable_unit_coercion?: boolean;
  updated_at?: string;
  bronze_count?: number;
  quarantine_count?: number;
  silver_row_count?: number;
  gold_count?: number;
}

export interface PipelineMetricsResponse {
  metrics: {
    run_id?: string;
    updated_at?: string;
    enable_unit_coercion?: boolean;
    bronze_count?: number;
    quarantine_count?: number;
    recovered_count?: number;
    dlq_count?: number;
    silver_count?: number;
    gold_count?: number;
    insufficient_for_naqi_count?: number;
    quarantine_breakdown?: Record<string, number>;
  };
  recent_runs: PipelineRunItem[];
}

export type SqlQueryId = 'quarantine_breakdown' | 'freshness_lag_p95' | 'zone_exposure_rank';

export interface AthenaSqlResponse {
  query_id: SqlQueryId;
  QueryExecutionId: string;
  status: string;
  bytes_scanned: number;
  columns: string[];
  rows: Record<string, string | null>[];
  error?: string;
}

export interface CitySearchResult {
  name: string;
  admin1?: string | null;
  country?: string | null;
  country_code?: string | null;
  lat: number;
  lon: number;
  timezone: string;
  elevation?: number | null;
}

export interface ExploreStation {
  name: string;
  station_id: string;
  d_km: number;
  age_hr: number | null;
  pm25: number | null;
  last_updated_utc: string | null;
  unit: string;
}

export interface ExploreResponse {
  lookup_mode: 'CITY_POINT_LOOKUP' | string;
  amenities_status: 'NO_CURATED_AMENITIES' | string;
  location: {
    name: string;
    admin1?: string | null;
    country?: string | null;
    lat: number;
    lon: number;
    timezone: string;
    h3_res8: string;
    h3_res7: string;
    h3_res4_parent: string;
    res4_role: string;
    cams_grid_bounds: [number, number, number, number];
  };
  summary: {
    exposure_band: ExposureBand | null;
    confidence_tier: ConfidenceTier;
    confidence_reason: string;
    metric_basis: MetricBasis;
    data_source_type: string;
    source_resolution_km: number;
    who_pm25_ratio: number | null;
    pm25: number | null;
    pm10: number | null;
    no2: number | null;
    so2: number | null;
    co_mg_m3: number | null;
    o3: number | null;
    openaq_status: string;
  };
  weather: {
    temperature_2m: number | null;
    relative_humidity_2m: number | null;
    wind_speed_10m: number | null;
    visibility: number | null;
    weather_code: number | null;
  };
  personas: {
    elder: { verdict: string; flags: string[] };
    cricket: { verdict: string; peak_band_2h: ExposureBand | null; flags: string[] };
  };
  stations: ExploreStation[];
  windows: WindowSlot[];
  best_window: WindowSlot | null;
  attribution: string;
  disclaimer: string;
}
