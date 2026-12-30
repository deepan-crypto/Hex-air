import { cellToParent, latLngToCell } from 'h3-js';
import type {
  AthenaSqlResponse,
  ExposureBand,
  GraphResponse,
  GroundAssessment,
  Persona,
  PipelineMetricsResponse,
  RecommendResponse,
  SqlQueryId,
  WindowSlot,
  WindowsResponse,
} from '../types/hexair';

export const CPCB_BAND_STYLE: Record<
  string,
  { label: string; hex: string; barClass: string; textClass: string; borderLeftClass: string; rgb: [number, number, number] }
> = {
  GOOD: {
    label: 'GOOD',
    hex: '#1F7A5A',
    barClass: 'bg-cpcb-good',
    textClass: 'text-cpcb-good',
    borderLeftClass: 'border-l-cpcb-good',
    rgb: [31, 122, 90],
  },
  SATISFACTORY: {
    label: 'SATISFACTORY',
    hex: '#6E8F2E',
    barClass: 'bg-cpcb-satisfactory',
    textClass: 'text-cpcb-satisfactory',
    borderLeftClass: 'border-l-cpcb-satisfactory',
    rgb: [110, 143, 46],
  },
  MODERATE: {
    label: 'MODERATE',
    hex: '#B87A14',
    barClass: 'bg-cpcb-moderate',
    textClass: 'text-cpcb-moderate',
    borderLeftClass: 'border-l-cpcb-moderate',
    rgb: [184, 122, 20],
  },
  POOR: {
    label: 'POOR',
    hex: '#C4532D',
    barClass: 'bg-cpcb-poor',
    textClass: 'text-cpcb-poor',
    borderLeftClass: 'border-l-cpcb-poor',
    rgb: [196, 83, 45],
  },
  VERY_POOR: {
    label: 'VERY POOR',
    hex: '#8E2F3B',
    barClass: 'bg-cpcb-very-poor',
    textClass: 'text-cpcb-very-poor',
    borderLeftClass: 'border-l-cpcb-very-poor',
    rgb: [142, 47, 59],
  },
  SEVERE: {
    label: 'SEVERE',
    hex: '#4E1A2C',
    barClass: 'bg-cpcb-severe',
    textClass: 'text-cpcb-severe',
    borderLeftClass: 'border-l-cpcb-severe',
    rgb: [78, 26, 44],
  },
  INSUFFICIENT_DATA: {
    label: 'INSUFFICIENT DATA',
    hex: '#7A828B',
    barClass: 'bg-cpcb-insufficient',
    textClass: 'text-cpcb-insufficient',
    borderLeftClass: 'border-l-cpcb-insufficient',
    rgb: [122, 130, 139],
  },
};

export const CONFIDENCE_BADGE_GLYPH: Record<string, string> = {
  HIGH: '■■■ HIGH',
  MEDIUM: '■■□ MEDIUM',
  LOW: '■□□ LOW',
  INSUFFICIENT_DATA: '□□□ INSUFFICIENT',
};

const BAND_ORDER: Record<string, number> = {
  GOOD: 0,
  SATISFACTORY: 1,
  MODERATE: 2,
  POOR: 3,
  VERY_POOR: 4,
  SEVERE: 5,
};

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371.0088;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.asin(Math.min(1, Math.sqrt(a)))).toFixed(2));
}

interface RawSeedGround {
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
  pm25: number;
  aqi: number;
  exposure_band: ExposureBand;
  confidence_tier: 'HIGH' | 'MEDIUM' | 'LOW';
  data_source_type: 'LIVE' | 'MODEL_ESTIMATE';
  nearest_station_km: number;
  age_min: number;
  metric_basis: 'CPCB_NAQI_STATION_BASED' | 'CPCB_BREAKPOINT_MODEL_ESTIMATE' | 'HOURLY_PM25_PROXY';
}

const SEED_GROUNDS: RawSeedGround[] = [
  {
    ground_id: 'lodhi_gardens',
    name: 'Lodhi Gardens',
    lat: 28.5931,
    lon: 77.2197,
    seating: true,
    flat_path: true,
    shade: true,
    road_buffer_m: 220,
    has_pitch: false,
    lighting: true,
    pm25: 184,
    aqi: 349,
    exposure_band: 'VERY_POOR',
    confidence_tier: 'HIGH',
    data_source_type: 'LIVE',
    nearest_station_km: 0.4,
    age_min: 28,
    metric_basis: 'HOURLY_PM25_PROXY',
  },
  {
    ground_id: 'nehru_park',
    name: 'Nehru Park Chanakyapuri',
    lat: 28.5955,
    lon: 77.1932,
    seating: true,
    flat_path: true,
    shade: true,
    road_buffer_m: 190,
    has_pitch: false,
    lighting: true,
    pm25: 84,
    aqi: 180,
    exposure_band: 'MODERATE',
    confidence_tier: 'MEDIUM',
    data_source_type: 'LIVE',
    nearest_station_km: 2.4,
    age_min: 42,
    metric_basis: 'CPCB_NAQI_STATION_BASED',
  },
  {
    ground_id: 'india_gate_lawns',
    name: 'Kartavya Path & India Gate Lawns',
    lat: 28.6129,
    lon: 77.2295,
    seating: true,
    flat_path: true,
    shade: false,
    road_buffer_m: 25,
    has_pitch: false,
    lighting: true,
    pm25: 192,
    aqi: 355,
    exposure_band: 'VERY_POOR',
    confidence_tier: 'HIGH',
    data_source_type: 'LIVE',
    nearest_station_km: 1.1,
    age_min: 31,
    metric_basis: 'HOURLY_PM25_PROXY',
  },
  {
    ground_id: 'talkatora_garden',
    name: 'Talkatora Garden',
    lat: 28.6227,
    lon: 77.1951,
    seating: false,
    flat_path: true,
    shade: true,
    road_buffer_m: 140,
    has_pitch: false,
    lighting: false,
    pm25: 112,
    aqi: 273,
    exposure_band: 'POOR',
    confidence_tier: 'MEDIUM',
    data_source_type: 'LIVE',
    nearest_station_km: 3.6,
    age_min: 55,
    metric_basis: 'CPCB_NAQI_STATION_BASED',
  },
  {
    ground_id: 'siri_fort_sports',
    name: 'Siri Fort Sports Complex Cricket Ground',
    lat: 28.5529,
    lon: 77.2165,
    seating: true,
    flat_path: true,
    shade: true,
    road_buffer_m: 260,
    has_pitch: true,
    lighting: true,
    pm25: 88,
    aqi: 193,
    exposure_band: 'MODERATE',
    confidence_tier: 'MEDIUM',
    data_source_type: 'LIVE',
    nearest_station_km: 3.2,
    age_min: 48,
    metric_basis: 'CPCB_NAQI_STATION_BASED',
  },
  {
    ground_id: 'feroz_shah_kotla',
    name: 'Arun Jaitley Practice Nets (Kotla)',
    lat: 28.6379,
    lon: 77.2432,
    seating: true,
    flat_path: false,
    shade: false,
    road_buffer_m: 30,
    has_pitch: true,
    lighting: true,
    pm25: 258,
    aqi: 406,
    exposure_band: 'SEVERE',
    confidence_tier: 'HIGH',
    data_source_type: 'LIVE',
    nearest_station_km: 0.7,
    age_min: 22,
    metric_basis: 'CPCB_NAQI_STATION_BASED',
  },
  {
    ground_id: 'roshanara_club_ground',
    name: 'Roshanara Club Cricket Ground',
    lat: 28.6745,
    lon: 77.2008,
    seating: true,
    flat_path: true,
    shade: true,
    road_buffer_m: 170,
    has_pitch: true,
    lighting: false,
    pm25: 104,
    aqi: 247,
    exposure_band: 'POOR',
    confidence_tier: 'MEDIUM',
    data_source_type: 'LIVE',
    nearest_station_km: 4.5,
    age_min: 75,
    metric_basis: 'HOURLY_PM25_PROXY',
  },
  {
    ground_id: 'yamuna_sports_complex',
    name: 'Yamuna Sports Complex',
    lat: 28.6612,
    lon: 77.3114,
    seating: true,
    flat_path: true,
    shade: false,
    road_buffer_m: 210,
    has_pitch: true,
    lighting: true,
    pm25: 142,
    aqi: 317,
    exposure_band: 'VERY_POOR',
    confidence_tier: 'MEDIUM',
    data_source_type: 'LIVE',
    nearest_station_km: 5.1,
    age_min: 64,
    metric_basis: 'CPCB_NAQI_STATION_BASED',
  },
  {
    ground_id: 'sanjay_lake_park',
    name: 'Sanjay Lake Park',
    lat: 28.6138,
    lon: 77.3026,
    seating: true,
    flat_path: false,
    shade: true,
    road_buffer_m: 310,
    has_pitch: false,
    lighting: false,
    pm25: 56,
    aqi: 93,
    exposure_band: 'SATISFACTORY',
    confidence_tier: 'LOW',
    data_source_type: 'MODEL_ESTIMATE',
    nearest_station_km: 9.8,
    age_min: 180,
    metric_basis: 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
  },
  {
    ground_id: 'jahanpanah_city_forest',
    name: 'Jahanpanah City Forest Trail',
    lat: 28.5327,
    lon: 77.2435,
    seating: false,
    flat_path: false,
    shade: true,
    road_buffer_m: 380,
    has_pitch: false,
    lighting: false,
    pm25: 54,
    aqi: 90,
    exposure_band: 'SATISFACTORY',
    confidence_tier: 'LOW',
    data_source_type: 'MODEL_ESTIMATE',
    nearest_station_km: 11.4,
    age_min: 180,
    metric_basis: 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
  },
  {
    ground_id: 'dwarka_sector11_park',
    name: 'DDA Sector 11 Park & Oval',
    lat: 28.5875,
    lon: 77.0493,
    seating: true,
    flat_path: true,
    shade: true,
    road_buffer_m: 240,
    has_pitch: true,
    lighting: true,
    pm25: 58,
    aqi: 97,
    exposure_band: 'SATISFACTORY',
    confidence_tier: 'LOW',
    data_source_type: 'MODEL_ESTIMATE',
    nearest_station_km: 12.6,
    age_min: 180,
    metric_basis: 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
  },
  {
    ground_id: 'tau_devi_lal_gurugram',
    name: 'Tau Devi Lal Cricket Stadium (Gurugram)',
    lat: 28.4426,
    lon: 77.0434,
    seating: true,
    flat_path: true,
    shade: false,
    road_buffer_m: 160,
    has_pitch: true,
    lighting: true,
    pm25: 76,
    aqi: 153,
    exposure_band: 'MODERATE',
    confidence_tier: 'LOW',
    data_source_type: 'MODEL_ESTIMATE',
    nearest_station_km: 14.2,
    age_min: 180,
    metric_basis: 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
  },
];

function verdictForBand(band: ExposureBand): { verdict: string; note: string } {
  switch (band) {
    case 'GOOD':
      return {
        verdict: 'LOWER_EXPOSURE_WINDOW',
        note: 'Lower-hazard window based on current pollution & visibility bands; not a guarantee of road safety.',
      };
    case 'SATISFACTORY':
      return {
        verdict: 'SHORT_LOW_EXERTION',
        note: 'Consider shorter exposure along this corridor and monitor sensitive breathing conditions.',
      };
    case 'MODERATE':
      return {
        verdict: 'SHIFT_TIME_OR_GROUND',
        note: 'Moderate exposure band: consider delaying travel or shifting to an alternate corridor.',
      };
    default:
      return {
        verdict: 'AVOID_OUTDOOR_STRESS',
        note: 'Avoid prolonged outdoor travel or exposed 2-wheeler commutes along this corridor right now.',
      };
  }
}

export function getFallbackGrounds(persona: Persona): GroundAssessment[] {
  return SEED_GROUNDS.map((s) => {
    const h3_res8 = latLngToCell(s.lat, s.lon, 8);
    const h3_res7 = latLngToCell(s.lat, s.lon, 7);
    const h3_res4_parent = cellToParent(h3_res8, 4);
    const v = verdictForBand(s.exposure_band);
    const visM = s.pm25 >= 220 ? 140 : s.pm25 >= 150 ? 320 : s.pm25 >= 100 ? 680 : 1250;
    const rh = visM < 500 ? 88 : visM < 1000 ? 78 : 62;
    const wCode = visM < 1000 ? 45 : 2;
    const flags: string[] = [];
    if (s.pm25 > 60) flags.push('WHO_4X_GAP');
    flags.push('LOW_WIND_STAGNATION (3.2 km/h)');
    if (visM < 1000) flags.push(`LOW_VISIBILITY_FOG (${visM} m)`);
    if (s.pm25 > 150) flags.push('RISING_3H_TREND');
    if (persona === 'elder' && (!s.seating || !s.flat_path)) flags.push('NO_SEATING_OR_UNEVEN');
    if (persona === 'elder' && s.seating && s.flat_path) flags.push('SEATING_YES · FLAT_PATH');
    if (persona === 'cricket' && (!s.has_pitch || !s.lighting)) flags.push('NO_PITCH_OR_LIGHTS');
    if (s.data_source_type === 'MODEL_ESTIMATE') flags.push('CAMS_MODEL_GRID_45KM');

    return {
      ground_id: s.ground_id,
      name: s.name,
      lat: s.lat,
      lon: s.lon,
      seating: s.seating,
      flat_path: s.flat_path,
      shade: s.shade,
      road_buffer_m: s.road_buffer_m,
      has_pitch: s.has_pitch,
      lighting: s.lighting,
      provenance: 'SIMULATED_CURATED',
      h3_res8,
      h3_res7,
      h3_res4_parent,
      res4_role: 'scale_illustration_only',
      persona,
      exposure_band: s.exposure_band,
      target_hour_band: s.exposure_band,
      aqi: s.aqi,
      pm25: s.pm25,
      who_pm25_ratio: Number((s.pm25 / 15).toFixed(1)),
      metric_basis: s.metric_basis,
      confidence_tier: s.confidence_tier,
      confidence_reason:
        s.data_source_type === 'LIVE'
          ? `Station ${s.nearest_station_km} km · Age ${s.age_min} min · PM2.5 present. High confidence means reliable reading, NOT clean air.`
          : 'CAMS 0.4° (~45 km) regional model estimate fallback only.',
      data_source_type: s.data_source_type,
      source_resolution_km: s.data_source_type === 'LIVE' ? 0 : 45,
      attribution:
        s.data_source_type === 'LIVE'
          ? 'OpenAQ v3 ground monitor'
          : 'Open-Meteo.com (CC BY 4.0) & Copernicus CAMS',
      is_calibrated_probability: false,
      cams_grid_bounds: [28.4, 77.0, 28.8, 77.4],
      nearest_station_km: s.nearest_station_km,
      freshest_age_hr: Number((s.age_min / 60).toFixed(2)),
      last_updated_age_min: s.age_min,
      verdict: v.verdict,
      flags,
      visibility: visM,
      relative_humidity_2m: rh,
      weather_code: wCode,
      advisory_note:
        persona === 'cricket' && s.exposure_band === 'VERY_POOR'
          ? 'Elevated 2-hour corridor hazard; delay travel until the 13:00–15:00 Moderate window.'
          : v.note,
    };
  });
}

export function getFallbackRecommend(groundId: string, persona: Persona, maxKm?: number): RecommendResponse {
  const all = getFallbackGrounds(persona);
  const origin = all.find((g) => g.ground_id === groundId) || all[0];
  const limitKm = maxKm ?? (persona === 'elder' ? 3.0 : 10.0);
  const originBandRank = BAND_ORDER[origin.exposure_band || 'SEVERE'] ?? 5;

  const recommendations: RecommendResponse['recommendations'] = [];
  const low_confidence_fallbacks: RecommendResponse['low_confidence_fallbacks'] = [];
  const rejected: RecommendResponse['rejected'] = [];

  for (const cand of all) {
    if (cand.ground_id === origin.ground_id) continue;
    const dKm = haversineKm(origin.lat, origin.lon, cand.lat, cand.lon);
    const codes: string[] = [];
    if (dKm > limitKm) codes.push('EXCEEDS_MAX_KM');
    if (persona === 'elder') {
      if (!cand.seating) codes.push('NO_ELDER_SEATING');
      if (!cand.flat_path) codes.push('UNEVEN_SURFACE');
    } else {
      if (!cand.has_pitch) codes.push('NO_PITCH');
      if (!cand.lighting) codes.push('NO_LIGHTING');
    }
    const candRank = BAND_ORDER[cand.exposure_band || 'SEVERE'] ?? 5;
    if (candRank > originBandRank - 1) codes.push('NOT_BETTER_BY_MARGIN');

    if (codes.length > 0) {
      rejected.push({
        ground_id: cand.ground_id,
        name: cand.name,
        straight_line_km: dKm,
        distance_type: 'straight_line_km',
        exposure_band: cand.exposure_band,
        confidence_tier: cand.confidence_tier,
        rejection_codes: codes,
      });
      continue;
    }

    const enriched = {
      ...cand,
      straight_line_km: dKm,
      distance_type: 'straight_line_km',
      exposure_band_rank: candRank,
      confidence_tier_rank: cand.confidence_tier === 'HIGH' ? 0 : cand.confidence_tier === 'MEDIUM' ? 1 : 2,
    };

    if (cand.confidence_tier === 'LOW') {
      low_confidence_fallbacks.push({ ...enriched, guard_tag: 'LOW_CONFIDENCE_CANDIDATE' });
    } else {
      recommendations.push(enriched);
    }
  }

  recommendations.sort((a, b) => a.exposure_band_rank - b.exposure_band_rank || a.straight_line_km - b.straight_line_km);
  low_confidence_fallbacks.sort((a, b) => a.exposure_band_rank - b.exposure_band_rank || a.straight_line_km - b.straight_line_km);

  return {
    origin_ground_id: origin.ground_id,
    persona,
    max_km: limitKm,
    distance_type: 'straight_line_km',
    fallback_promoted: false,
    recommendations,
    low_confidence_fallbacks,
    rejected: rejected.sort((a, b) => a.straight_line_km - b.straight_line_km),
  };
}

const STATION_DIRECTORY: Record<string, { primaryId: string; primaryName: string; secondaryId: string; secondaryName: string }> = {
  lodhi_gardens: {
    primaryId: 'IND-DL-014',
    primaryName: 'Siri Fort, Delhi - CPCB',
    secondaryId: 'IND-DL-018',
    secondaryName: 'R K Puram, Delhi - DPCC',
  },
  nehru_park: {
    primaryId: 'IND-DL-029',
    primaryName: 'Punjabi Bagh, Delhi - DPCC',
    secondaryId: 'IND-DL-021',
    secondaryName: 'Pusa Road, Delhi - DPCC',
  },
  india_gate_lawns: {
    primaryId: 'IND-DL-019',
    primaryName: 'Okhla Phase-2, Delhi - DPCC',
    secondaryId: 'IND-DL-012',
    secondaryName: 'JLN Stadium, Delhi - DPCC',
  },
  talkatora_garden: {
    primaryId: 'IND-DL-033',
    primaryName: 'Burari Crossing, Delhi - IMD',
    secondaryId: 'IND-DL-031',
    secondaryName: 'North Campus DU, Delhi - IMD',
  },
  siri_fort_sports: {
    primaryId: 'IND-DL-018',
    primaryName: 'R K Puram, Delhi - DPCC',
    secondaryId: 'IND-DL-014',
    secondaryName: 'Siri Fort, Delhi - CPCB',
  },
  feroz_shah_kotla: {
    primaryId: 'IND-DL-007',
    primaryName: 'ITO, Delhi - CPCB',
    secondaryId: 'IND-DL-024',
    secondaryName: 'Patparganj, Delhi - DPCC',
  },
  roshanara_club_ground: {
    primaryId: 'IND-DL-012',
    primaryName: 'JLN Stadium, Delhi - DPCC',
    secondaryId: 'IND-DL-015',
    secondaryName: 'Mandir Marg, Delhi - DPCC',
  },
  yamuna_sports_complex: {
    primaryId: 'IND-DL-024',
    primaryName: 'Patparganj, Delhi - DPCC',
    secondaryId: 'IND-DL-009',
    secondaryName: 'Anand Vihar, Delhi - DPCC',
  },
};

export function getFallbackGraph(groundId: string): GraphResponse {
  const all = getFallbackGrounds('elder');
  const g = all.find((x) => x.ground_id === groundId) || all[0];
  const stPair = STATION_DIRECTORY[g.ground_id];
  const isModelOnly = g.data_source_type === 'MODEL_ESTIMATE';

  const edges: GraphResponse['edges'] = isModelOnly
    ? [
        {
          station_id: 'CAMS-0.4°',
          station_name: 'Copernicus CAMS Global Grid (~45 km)',
          data_source_type: 'MODEL_ESTIMATE',
          d_km: 0,
          age_hr: 1.5,
          source_tier: 0.45,
          completeness: 1.0,
          weight: 1.0,
          contribution_pct: 100,
          pm25: g.pm25 ?? 56,
          is_calibrated_probability: false,
          returned_lat: 28.6,
          returned_lon: 77.2,
        },
      ]
    : [
        {
          station_id: stPair?.primaryId || 'IND-DL-014',
          station_name: stPair?.primaryName || 'Siri Fort, Delhi - CPCB',
          data_source_type: 'LIVE',
          d_km: g.nearest_station_km ?? 0.4,
          age_hr: g.freshest_age_hr ?? 0.47,
          source_tier: 1.0,
          completeness: 1.0,
          weight: 0.78,
          contribution_pct: 78,
          pm25: g.pm25 ?? 184,
          is_calibrated_probability: false,
          returned_lat: g.lat + 0.004,
          returned_lon: g.lon + 0.005,
        },
        {
          station_id: stPair?.secondaryId || 'IND-DL-029',
          station_name: stPair?.secondaryName || 'Punjabi Bagh, Delhi - DPCC',
          data_source_type: 'LIVE',
          d_km: Number(((g.nearest_station_km ?? 1.2) + 3.6).toFixed(1)),
          age_hr: 1.2,
          source_tier: 1.0,
          completeness: 1.0,
          weight: 0.19,
          contribution_pct: 19,
          pm25: Math.round((g.pm25 ?? 184) * 1.08),
          is_calibrated_probability: false,
          returned_lat: g.lat + 0.028,
          returned_lon: g.lon - 0.031,
        },
        {
          station_id: 'CAMS-0.4°',
          station_name: 'Copernicus CAMS Global Grid (~45 km)',
          data_source_type: 'MODEL_ESTIMATE',
          d_km: 0,
          age_hr: 1.5,
          source_tier: 0.45,
          completeness: 1.0,
          weight: 0.03,
          contribution_pct: 3,
          pm25: 115.9,
          is_calibrated_probability: false,
          returned_lat: 28.6,
          returned_lon: 77.2,
        },
      ];

  return {
    ground_id: g.ground_id,
    ground_name: g.name,
    lat: g.lat,
    lon: g.lon,
    h3_res8: g.h3_res8,
    h3_res7: g.h3_res7,
    h3_res4_parent: g.h3_res4_parent,
    res4_role: 'scale_illustration_only',
    confidence_tier: g.confidence_tier,
    confidence_reason: g.confidence_reason,
    data_source_type: g.data_source_type,
    source_resolution_km: g.source_resolution_km,
    attribution: g.attribution,
    is_calibrated_probability: false,
    blended_pm25: g.pm25,
    nearest_station_km: g.nearest_station_km,
    freshest_age_hr: g.freshest_age_hr,
    cams_grid_bounds: [28.4, 77.0, 28.8, 77.4],
    edges,
  };
}

export function getFallbackWindows(groundId: string, persona: Persona): WindowsResponse {
  const all = getFallbackGrounds(persona);
  const g = all.find((x) => x.ground_id === groundId) || all[0];
  const factor = (g.pm25 || 184) / 184;
  const base = [184, 178, 164, 132, 108, 84, 78, 86, 112, 138, 162, 188, 210, 232, 256, 268, 262, 254, 242, 230, 218, 204, 196, 188];
  const baseNow = new Date();
  baseNow.setUTCMinutes(0, 0, 0);

  const slots: WindowSlot[] = base.map((val, idx) => {
    const pm25 = Math.round(val * factor);
    let band: ExposureBand = 'SEVERE';
    if (pm25 <= 30) band = 'GOOD';
    else if (pm25 <= 60) band = 'SATISFACTORY';
    else if (pm25 <= 90) band = 'MODERATE';
    else if (pm25 <= 120) band = 'POOR';
    else if (pm25 <= 250) band = 'VERY_POOR';

    const slotDt = new Date(baseNow.getTime() + idx * 3600 * 1000);
    const hr = slotDt.getUTCHours();
    const slotVis = hr >= 11 && hr <= 16 ? 1350 : hr >= 22 || hr <= 6 ? 170 : 420;
    return {
      hour_ts: slotDt.toISOString().slice(0, 19) + 'Z',
      metric_basis: idx < 3 ? 'HOURLY_PM25_PROXY' : 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
      exposure_band: band,
      verdict: band === 'MODERATE' ? 'SHIFT_TIME_OR_GROUND' : 'AVOID_OUTDOOR_STRESS',
      flags: pm25 > 60 ? ['WHO_4X_GAP'] : [],
      pm25,
      aqi: Math.min(500, Math.round(pm25 * 1.8)),
      data_source_type: idx < 3 ? 'LIVE' : 'MODEL_ESTIMATE',
      visibility: slotVis,
      relative_humidity_2m: slotVis < 500 ? 86 : 64,
      weather_code: slotVis < 1000 ? 45 : 2,
    };
  });

  const best_window = slots.reduce((best, cur) =>
    (cur.pm25 ?? 999) < (best.pm25 ?? 999) ? cur : best,
  );

  return { ground_id: g.ground_id, persona, slots, best_window };
}

const _TODAY_UTC = new Date().toISOString().slice(0, 10);
const _TODAY_COMPACT = _TODAY_UTC.replace(/-/g, '');

export const FALLBACK_METRICS: PipelineMetricsResponse = {
  metrics: {
    run_id: `replay-${_TODAY_COMPACT}T141500Z`,
    updated_at: new Date().toISOString(),
    enable_unit_coercion: true,
    bronze_count: 412,
    quarantine_count: 19,
    recovered_count: 7,
    dlq_count: 0,
    silver_count: 389,
    gold_count: 24,
    insufficient_for_naqi_count: 5,
    quarantine_breakdown: {
      BAD_UNIT_FORMAT: 7,
      UNSUPPORTED_AQI_SCALE: 4,
      NEGATIVE_CONCENTRATION: 3,
      MISSING_COORDS: 3,
      UNKNOWN_STATION: 2,
    },
  },
  recent_runs: [
    { run_id: `replay-${_TODAY_COMPACT}T1415`, trigger: 'replay', enable_unit_coercion: true, status: 'SUCCEEDED' },
    { run_id: `chaos-${_TODAY_COMPACT}T1402`, trigger: 'manual', enable_unit_coercion: false, status: 'QUARANTINED' },
    { run_id: `sched-${_TODAY_COMPACT}T1330`, trigger: 'schedule', enable_unit_coercion: false, status: 'SUCCEEDED' },
    { run_id: `sched-${_TODAY_COMPACT}T1300`, trigger: 'schedule', enable_unit_coercion: false, status: 'SUCCEEDED' },
  ],
};

export const FALLBACK_SQL: Record<SqlQueryId, AthenaSqlResponse> = {
  quarantine_breakdown: {
    query_id: 'quarantine_breakdown',
    QueryExecutionId: 'a94f1c2e-8b3d-4e71-9c02-5d1a7e8f3104',
    status: 'SUCCEEDED',
    bytes_scanned: 43827,
    columns: ['reason', 'dt', 'event_count'],
    rows: [
      { reason: 'BAD_UNIT_FORMAT', dt: _TODAY_UTC, event_count: '7' },
      { reason: 'UNSUPPORTED_AQI_SCALE', dt: _TODAY_UTC, event_count: '4' },
      { reason: 'NEGATIVE_CONCENTRATION', dt: _TODAY_UTC, event_count: '3' },
      { reason: 'MISSING_COORDS', dt: _TODAY_UTC, event_count: '3' },
      { reason: 'UNKNOWN_STATION', dt: _TODAY_UTC, event_count: '2' },
    ],
  },
  freshness_lag_p95: {
    query_id: 'freshness_lag_p95',
    QueryExecutionId: 'b71d4e08-3f12-4c88-a411-9e2b6c104d22',
    status: 'SUCCEEDED',
    bytes_scanned: 121241,
    columns: ['data_source_type', 'obs_count', 'p95_lag_minutes', 'late_count'],
    rows: [
      { data_source_type: 'LIVE', obs_count: '245', p95_lag_minutes: '34.0', late_count: '11' },
      { data_source_type: 'MODEL_ESTIMATE', obs_count: '144', p95_lag_minutes: '180.0', late_count: '0' },
    ],
  },
  zone_exposure_rank: {
    query_id: 'zone_exposure_rank',
    QueryExecutionId: 'c48e9a11-7d04-4f29-8b63-1a5d9e3f0719',
    status: 'SUCCEEDED',
    bytes_scanned: 19660,
    columns: ['ground_id', 'ground_name', 'h3_res7', 'exposure_band', 'confidence_tier', 'metric_basis', 'pm25', 'aqi'],
    rows: [
      { ground_id: 'sanjay_lake_park', ground_name: 'Sanjay Lake Park', h3_res7: '873da10a8ffffff', exposure_band: 'SATISFACTORY', confidence_tier: 'LOW', metric_basis: 'CPCB_BREAKPOINT_MODEL_ESTIMATE', pm25: '56.0', aqi: '93' },
      { ground_id: 'nehru_park', ground_name: 'Nehru Park Chanakyapuri', h3_res7: '873da10a1ffffff', exposure_band: 'MODERATE', confidence_tier: 'MEDIUM', metric_basis: 'CPCB_NAQI_STATION_BASED', pm25: '84.0', aqi: '180' },
      { ground_id: 'siri_fort_sports', ground_name: 'Siri Fort Sports Complex Cricket Ground', h3_res7: '873da10a3ffffff', exposure_band: 'MODERATE', confidence_tier: 'MEDIUM', metric_basis: 'CPCB_NAQI_STATION_BASED', pm25: '88.0', aqi: '193' },
      { ground_id: 'lodhi_gardens', ground_name: 'Lodhi Gardens', h3_res7: '873da10a3ffffff', exposure_band: 'VERY_POOR', confidence_tier: 'HIGH', metric_basis: 'HOURLY_PM25_PROXY', pm25: '184.0', aqi: '349' },
    ],
  },
};
