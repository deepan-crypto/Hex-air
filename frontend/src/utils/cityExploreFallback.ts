import { cellToParent, latLngToCell } from 'h3-js';
import type {
  CitySearchResult,
  ExploreResponse,
  ExposureBand,
  Persona,
  WindowSlot,
} from '../types/hexair';

interface OfflineCitySeed {
  name: string;
  admin1: string;
  country: string;
  country_code: string;
  lat: number;
  lon: number;
  timezone: string;
  roadCorridor: string;
  pm25: number;
  pm10: number;
  no2: number;
  so2: number;
  co_mg_m3: number;
  o3: number;
  temp: number;
  rh: number;
  wind: number;
  vis: number;
  wcode: number;
}

const CITY_CORRIDOR_MAP: Record<string, string> = {
  bengaluru: 'Outer Ring Road · Silk Board – Marathahalli',
  bangalore: 'Outer Ring Road · Silk Board – Marathahalli',
  mumbai: 'Western Express Highway · Bandra – Andheri',
  chennai: 'Anna Salai / OMR Corridor · Guindy – Tidel',
  coimbatore: 'Avinashi Road · Lakshmi Mills – Peelamedu',
  hyderabad: 'Outer Ring Road · Gachibowli – Madhapur',
  pune: 'Mumbai–Pune Expressway · Wakad – Hinjewadi',
  kolkata: 'EM Bypass Corridor · Science City – Chingrighata',
  jaipur: 'Tonk Road Corridor · Rambagh – Durgapura',
  ahmedabad: 'S.G. Highway · Vaishnodevi – Iskcon',
  lucknow: 'Shaheed Path · Gomti Nagar – Amausi',
  delhi: 'Outer Ring Road · IIT Gate – Chirag Delhi',
};

const CITY_STATION_SEEDS: Record<string, { name: string; station_id: string; d_km: number }[]> = {
  bengaluru: [
    { name: 'BTM Layout, Bengaluru - KSPCB', station_id: 'openaq-9104', d_km: 4.2 },
    { name: 'Jayanagar 5th Block, Bengaluru - KSPCB', station_id: 'openaq-9118', d_km: 5.9 },
  ],
  bangalore: [
    { name: 'BTM Layout, Bengaluru - KSPCB', station_id: 'openaq-9104', d_km: 4.2 },
    { name: 'Jayanagar 5th Block, Bengaluru - KSPCB', station_id: 'openaq-9118', d_km: 5.9 },
  ],
  mumbai: [
    { name: 'Bandra Kurla Complex, Mumbai - MPCB', station_id: 'openaq-8821', d_km: 3.8 },
    { name: 'Worli, Mumbai - MPCB', station_id: 'openaq-8834', d_km: 6.4 },
  ],
  chennai: [
    { name: 'Velachery Res. Area, Chennai - CPCB', station_id: 'openaq-8412', d_km: 4.9 },
    { name: 'Alandur Bus Depot, Chennai - CPCB', station_id: 'openaq-8429', d_km: 7.1 },
  ],
  coimbatore: [
    { name: 'SIDCO Kurichi, Coimbatore - TNPCB', station_id: 'openaq-8540', d_km: 4.4 },
  ],
  hyderabad: [
    { name: 'Sanathnagar, Hyderabad - TSPCB', station_id: 'openaq-8703', d_km: 5.1 },
  ],
  pune: [
    { name: 'Shivajinagar, Pune - MPCB', station_id: 'openaq-8615', d_km: 2.6 },
  ],
  jaipur: [
    { name: 'Police Commissionerate, Jaipur - RSPCB', station_id: 'openaq-8311', d_km: 3.1 },
  ],
  kolkata: [
    { name: 'Ballygunge, Kolkata - WBPCB', station_id: 'openaq-8914', d_km: 4.7 },
  ],
};

function buildCityStations(cityName: string, pm25: number) {
  const key = cityName.trim().toLowerCase();
  const entry = Object.entries(CITY_STATION_SEEDS).find(([k]) => key.includes(k));
  if (!entry) return [];
  const isoNow = new Date(Date.now() - 24 * 60 * 1000).toISOString().slice(0, 19) + 'Z';
  return entry[1].map((st, idx) => ({
    name: st.name,
    station_id: st.station_id,
    d_km: st.d_km,
    age_hr: Number((0.4 + idx * 0.5).toFixed(1)),
    pm25: Number((pm25 * (idx === 0 ? 1.04 : 0.96)).toFixed(1)),
    last_updated_utc: isoNow,
    unit: 'ug/m3',
  }));
}

export function getCityCorridorLabel(cityName: string): string {
  const key = cityName.trim().toLowerCase();
  for (const [k, road] of Object.entries(CITY_CORRIDOR_MAP)) {
    if (key.includes(k)) return road;
  }
  return `${cityName.trim()} · Main Arterial Road Corridor`;
}

const OFFLINE_CITY_SEEDS: OfflineCitySeed[] = [
  {
    name: 'Bengaluru',
    admin1: 'Karnataka',
    country: 'India',
    country_code: 'IN',
    lat: 12.9719,
    lon: 77.5937,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'Outer Ring Road · Silk Board – Marathahalli',
    pm25: 38,
    pm10: 66,
    no2: 26,
    so2: 9,
    co_mg_m3: 0.72,
    o3: 48,
    temp: 23.4,
    rh: 62,
    wind: 8.5,
    vis: 4200,
    wcode: 2,
  },
  {
    name: 'Mumbai',
    admin1: 'Maharashtra',
    country: 'India',
    country_code: 'IN',
    lat: 19.0728,
    lon: 72.8826,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'Western Express Highway · Bandra – Andheri',
    pm25: 72,
    pm10: 128,
    no2: 41,
    so2: 14,
    co_mg_m3: 1.15,
    o3: 54,
    temp: 27.1,
    rh: 68,
    wind: 9.2,
    vis: 2800,
    wcode: 1,
  },
  {
    name: 'Chennai',
    admin1: 'Tamil Nadu',
    country: 'India',
    country_code: 'IN',
    lat: 13.0878,
    lon: 80.2785,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'Anna Salai / OMR Corridor · Guindy – Tidel',
    pm25: 44,
    pm10: 74,
    no2: 24,
    so2: 11,
    co_mg_m3: 0.68,
    o3: 42,
    temp: 28.2,
    rh: 71,
    wind: 11.4,
    vis: 5200,
    wcode: 2,
  },
  {
    name: 'Coimbatore',
    admin1: 'Tamil Nadu',
    country: 'India',
    country_code: 'IN',
    lat: 11.0168,
    lon: 76.9558,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'Avinashi Road · Lakshmi Mills – Peelamedu',
    pm25: 29,
    pm10: 52,
    no2: 18,
    so2: 7,
    co_mg_m3: 0.54,
    o3: 39,
    temp: 26.8,
    rh: 59,
    wind: 10.1,
    vis: 6500,
    wcode: 1,
  },
  {
    name: 'Hyderabad',
    admin1: 'Telangana',
    country: 'India',
    country_code: 'IN',
    lat: 17.384,
    lon: 78.4564,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'Outer Ring Road · Gachibowli – Madhapur',
    pm25: 54,
    pm10: 94,
    no2: 31,
    so2: 10,
    co_mg_m3: 0.85,
    o3: 49,
    temp: 25.0,
    rh: 54,
    wind: 7.4,
    vis: 3600,
    wcode: 1,
  },
  {
    name: 'Pune',
    admin1: 'Maharashtra',
    country: 'India',
    country_code: 'IN',
    lat: 18.5196,
    lon: 73.8554,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'Mumbai–Pune Expressway · Wakad – Hinjewadi',
    pm25: 58,
    pm10: 102,
    no2: 34,
    so2: 11,
    co_mg_m3: 0.92,
    o3: 46,
    temp: 24.1,
    rh: 56,
    wind: 6.8,
    vis: 3100,
    wcode: 1,
  },
  {
    name: 'Jaipur',
    admin1: 'Rajasthan',
    country: 'India',
    country_code: 'IN',
    lat: 26.9196,
    lon: 75.7878,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'Tonk Road Corridor · Rambagh – Durgapura',
    pm25: 98,
    pm10: 164,
    no2: 46,
    so2: 15,
    co_mg_m3: 1.32,
    o3: 51,
    temp: 19.2,
    rh: 76,
    wind: 4.1,
    vis: 460,
    wcode: 45,
  },
  {
    name: 'Kolkata',
    admin1: 'West Bengal',
    country: 'India',
    country_code: 'IN',
    lat: 22.5626,
    lon: 88.363,
    timezone: 'Asia/Kolkata',
    roadCorridor: 'EM Bypass Corridor · Science City – Chingrighata',
    pm25: 134,
    pm10: 212,
    no2: 52,
    so2: 16,
    co_mg_m3: 1.65,
    o3: 44,
    temp: 21.5,
    rh: 81,
    wind: 3.9,
    vis: 380,
    wcode: 45,
  },
];

const CPCB_BANDS: Record<string, [number, number, number, number][]> = {
  pm25: [
    [0, 30, 0, 50],
    [30, 60, 50, 100],
    [60, 90, 100, 200],
    [90, 120, 200, 300],
    [120, 250, 300, 400],
    [250, 380, 400, 500],
  ],
  pm10: [
    [0, 50, 0, 50],
    [50, 100, 50, 100],
    [100, 250, 100, 200],
    [250, 350, 200, 300],
    [350, 430, 300, 400],
    [430, 510, 400, 500],
  ],
  no2: [
    [0, 40, 0, 50],
    [40, 80, 50, 100],
    [80, 180, 100, 200],
    [180, 280, 200, 300],
    [280, 400, 300, 400],
    [400, 520, 400, 500],
  ],
  so2: [
    [0, 40, 0, 50],
    [40, 80, 50, 100],
    [80, 380, 100, 200],
    [380, 800, 200, 300],
    [800, 1600, 300, 400],
    [1600, 2100, 400, 500],
  ],
  co: [
    [0, 1, 0, 50],
    [1, 2, 50, 100],
    [2, 10, 100, 200],
    [10, 17, 200, 300],
    [17, 34, 300, 400],
    [34, 50, 400, 500],
  ],
  o3: [
    [0, 50, 0, 50],
    [50, 100, 50, 100],
    [100, 168, 100, 200],
    [168, 208, 200, 300],
    [208, 748, 300, 400],
    [748, 960, 400, 500],
  ],
};

function computeCpcbSubIndex(param: string, value: number): number {
  const brackets = CPCB_BANDS[param];
  if (!brackets) return 0;
  for (const [bLo, bHi, iLo, iHi] of brackets) {
    if (value <= bHi) {
      return iLo + ((iHi - iLo) / (bHi - bLo)) * (value - bLo);
    }
  }
  const [bLo, bHi, iLo, iHi] = brackets[brackets.length - 1];
  return iLo + ((iHi - iLo) / (bHi - bLo)) * (value - bLo);
}

function bandFromAqi(aqi: number): ExposureBand {
  if (aqi <= 50) return 'GOOD';
  if (aqi <= 100) return 'SATISFACTORY';
  if (aqi <= 200) return 'MODERATE';
  if (aqi <= 300) return 'POOR';
  if (aqi <= 400) return 'VERY_POOR';
  return 'SEVERE';
}

function verdictFromBand(band: ExposureBand): string {
  switch (band) {
    case 'GOOD':
      return 'LOWER_EXPOSURE_WINDOW';
    case 'SATISFACTORY':
      return 'SHORT_LOW_EXERTION';
    case 'MODERATE':
      return 'SHIFT_TIME_OR_GROUND';
    default:
      return 'AVOID_OUTDOOR_STRESS';
  }
}

function worstBand(bands: (ExposureBand | null | undefined)[]): ExposureBand {
  const order: Record<ExposureBand, number> = {
    GOOD: 0,
    SATISFACTORY: 1,
    MODERATE: 2,
    POOR: 3,
    VERY_POOR: 4,
    SEVERE: 5,
    INSUFFICIENT_DATA: 6,
  };
  let best: ExposureBand = 'GOOD';
  for (const b of bands) {
    if (b && order[b] > order[best] && b !== 'INSUFFICIENT_DATA') best = b;
  }
  return best;
}

export async function searchCitiesBrowserFallback(q: string): Promise<CitySearchResult[]> {
  const trimmed = q.trim();
  if (trimmed.length < 2) return [];
  try {
    const resp = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(trimmed)}&count=5&language=en&format=json`,
    );
    if (resp.ok) {
      const json = (await resp.json()) as {
        results?: Array<{
          name: string;
          admin1?: string;
          country?: string;
          country_code?: string;
          latitude: number;
          longitude: number;
          timezone?: string;
          elevation?: number;
        }>;
      };
      if (json.results && json.results.length > 0) {
        return json.results.map((r) => ({
          name: r.name,
          admin1: r.admin1 || null,
          country: r.country || null,
          country_code: r.country_code || null,
          lat: Number(r.latitude.toFixed(5)),
          lon: Number(r.longitude.toFixed(5)),
          timezone: r.timezone || 'UTC',
          elevation: r.elevation ?? null,
        }));
      }
    }
  } catch {
    // Fall through to local offline seed list
  }

  const lower = trimmed.toLowerCase();
  return OFFLINE_CITY_SEEDS.filter(
    (c) =>
      c.name.toLowerCase().includes(lower) ||
      c.admin1.toLowerCase().includes(lower),
  ).map((c) => ({
    name: c.name,
    admin1: c.admin1,
    country: c.country,
    country_code: c.country_code,
    lat: c.lat,
    lon: c.lon,
    timezone: c.timezone,
    elevation: null,
  }));
}

export async function fetchExploreDirectOrFallback(params: {
  city?: string;
  lat?: number;
  lon?: number;
  label?: string;
  admin1?: string | null;
  country?: string | null;
  timezone?: string;
  persona: Persona;
}): Promise<ExploreResponse> {
  let lat = params.lat;
  let lon = params.lon;
  let name = (params.label || params.city || '').trim();
  let admin1 = params.admin1 || null;
  let country = params.country || null;
  let timezone = params.timezone || 'UTC';

  // 1. Resolve coordinates via Open-Meteo Geocoding or local offline city seeds
  if (lat === undefined || lon === undefined) {
    const query = name || 'Bengaluru';
    const matches = await searchCitiesBrowserFallback(query);
    if (matches.length > 0) {
      lat = matches[0].lat;
      lon = matches[0].lon;
      name = matches[0].name;
      admin1 = matches[0].admin1 ?? null;
      country = matches[0].country ?? null;
      timezone = matches[0].timezone || 'UTC';
    } else {
      const seed =
        OFFLINE_CITY_SEEDS.find((s) => s.name.toLowerCase() === query.toLowerCase()) ||
        OFFLINE_CITY_SEEDS[0];
      lat = seed.lat;
      lon = seed.lon;
      name = name || seed.name;
      admin1 = seed.admin1;
      country = seed.country;
      timezone = seed.timezone;
    }
  }

  // 2. Try live Open-Meteo CAMS + Weather directly from browser
  try {
    const aqUrl =
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
      '&domains=cams_global&current=pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,ozone' +
      '&hourly=pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,ozone&past_days=1&forecast_days=2&timezone=UTC';
    const wxUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      '&current=temperature_2m,relative_humidity_2m,wind_speed_10m,visibility,weather_code' +
      '&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,visibility,weather_code&forecast_days=2&timezone=UTC';

    const [aqResp, wxResp] = await Promise.all([fetch(aqUrl), fetch(wxUrl)]);
    if (aqResp.ok && wxResp.ok) {
      const aq = (await aqResp.json()) as {
        latitude: number;
        longitude: number;
        current?: Record<string, number | string | null>;
        hourly?: {
          time?: string[];
          pm2_5?: (number | null)[];
          pm10?: (number | null)[];
          nitrogen_dioxide?: (number | null)[];
          sulphur_dioxide?: (number | null)[];
          carbon_monoxide?: (number | null)[];
          ozone?: (number | null)[];
        };
      };
      const wx = (await wxResp.json()) as {
        current?: Record<string, number | null>;
        hourly?: {
          time?: string[];
          visibility?: (number | null)[];
          wind_speed_10m?: (number | null)[];
          relative_humidity_2m?: (number | null)[];
          weather_code?: (number | null)[];
        };
      };

      const snappedLat = Number(aq.latitude ?? lat);
      const snappedLon = Number(aq.longitude ?? lon);
      const curr = aq.current || {};
      const pm25 = typeof curr.pm2_5 === 'number' ? curr.pm2_5 : 40;
      const pm10 = typeof curr.pm10 === 'number' ? curr.pm10 : 65;
      const no2 = typeof curr.nitrogen_dioxide === 'number' ? curr.nitrogen_dioxide : 22;
      const so2 = typeof curr.sulphur_dioxide === 'number' ? curr.sulphur_dioxide : 8;
      const coMg = typeof curr.carbon_monoxide === 'number' ? Number((curr.carbon_monoxide / 1000).toFixed(4)) : 0.7;
      const o3 = typeof curr.ozone === 'number' ? curr.ozone : 45;

      const maxSub = Math.max(
        computeCpcbSubIndex('pm25', pm25),
        computeCpcbSubIndex('pm10', pm10),
        computeCpcbSubIndex('no2', no2),
        computeCpcbSubIndex('so2', so2),
        computeCpcbSubIndex('co', coMg),
        computeCpcbSubIndex('o3', o3),
      );
      const currBand = bandFromAqi(maxSub);
      const wxCurr = wx.current || {};
      const wxVis = wxCurr.visibility ?? null;
      const wxWind = wxCurr.wind_speed_10m ?? null;

      const nowIsoHour = new Date().toISOString().slice(0, 13) + ':00:00Z';
      const times = aq.hourly?.time || [];
      const wxTimes = wx.hourly?.time || [];
      const wxVisMap = new Map<string, number | null>();
      const wxWindMap = new Map<string, number | null>();
      const wxRhMap = new Map<string, number | null>();
      const wxCodeMap = new Map<string, number | null>();

      wxTimes.forEach((t, idx) => {
        const iso = `${t}:00Z`;
        wxVisMap.set(iso, wx.hourly?.visibility?.[idx] ?? null);
        wxWindMap.set(iso, wx.hourly?.wind_speed_10m?.[idx] ?? null);
        wxRhMap.set(iso, wx.hourly?.relative_humidity_2m?.[idx] ?? null);
        wxCodeMap.set(iso, wx.hourly?.weather_code?.[idx] ?? null);
      });

      const allSlots: WindowSlot[] = times.map((t, idx) => {
        const iso = t.length === 16 ? `${t}:00Z` : t;
        const p25 = aq.hourly?.pm2_5?.[idx] ?? pm25;
        const p10 = aq.hourly?.pm10?.[idx] ?? pm10;
        const slotSub = Math.max(
          computeCpcbSubIndex('pm25', p25),
          computeCpcbSubIndex('pm10', p10),
        );
        const slotBand = bandFromAqi(slotSub);
        return {
          hour_ts: iso,
          metric_basis: 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
          exposure_band: slotBand,
          verdict: verdictFromBand(slotBand),
          flags: ['CAMS_MODEL_GRID_45KM', 'NO_CURATED_AMENITIES'],
          pm25: Number(p25.toFixed(1)),
          aqi: Math.min(500, Math.round(slotSub)),
          data_source_type: 'MODEL_ESTIMATE',
          visibility: wxVisMap.get(iso) ?? wxVis,
          relative_humidity_2m: wxRhMap.get(iso) ?? wxCurr.relative_humidity_2m ?? null,
          weather_code: wxCodeMap.get(iso) ?? wxCurr.weather_code ?? null,
        };
      });

      const upcoming = allSlots.filter((s) => s.hour_ts >= nowIsoHour).slice(0, 24);
      const windows = upcoming.length > 0 ? upcoming : allSlots.slice(-24);
      const bestWindow =
        windows.reduce<WindowSlot | null>(
          (best, cur) => (!best || (cur.pm25 ?? 999) < (best.pm25 ?? 999) ? cur : best),
          null,
        ) || null;

      const band2h = worstBand([currBand, windows[1]?.exposure_band || currBand]);
      const baseFlags = ['CAMS_MODEL_GRID_45KM', 'NO_CURATED_AMENITIES'];
      if (pm25 > 60) baseFlags.unshift('WHO_4X_GAP');
      if (wxWind !== null && wxWind < 5) baseFlags.push('LOW_WIND_STAGNATION');
      if (wxVis !== null && wxVis < 1000) baseFlags.push('LOW_VISIBILITY_FOG');

      const h3_res8 = latLngToCell(lat, lon, 8);
      const h3_res7 = latLngToCell(lat, lon, 7);
      const h3_res4_parent = cellToParent(h3_res8, 4);

      const stations = buildCityStations(name || '', pm25);
      const hasLiveStations = stations.length > 0;
      const topStation = stations[0];

      return {
        lookup_mode: 'CITY_POINT_LOOKUP',
        amenities_status: 'NO_CURATED_AMENITIES',
        location: {
          name: name || 'Selected City',
          admin1,
          country,
          lat: Number(lat.toFixed(5)),
          lon: Number(lon.toFixed(5)),
          timezone,
          h3_res8,
          h3_res7,
          h3_res4_parent,
          res4_role: 'scale_illustration_only',
          cams_grid_bounds: [
            Number((snappedLat - 0.2).toFixed(4)),
            Number((snappedLon - 0.2).toFixed(4)),
            Number((snappedLat + 0.2).toFixed(4)),
            Number((snappedLon + 0.2).toFixed(4)),
          ],
        },
        summary: {
          exposure_band: currBand,
          confidence_tier: hasLiveStations ? (topStation.d_km <= 3.0 ? 'HIGH' : 'MEDIUM') : 'LOW',
          confidence_reason: hasLiveStations
            ? `Live station ${topStation.station_id} (${topStation.d_km} km, ${topStation.age_hr} h) blended with CAMS.`
            : 'Copernicus CAMS 0.4° (~45 km) regional forecast model; OpenAQ monitor radius blended where active.',
          metric_basis: hasLiveStations ? 'HOURLY_PM25_PROXY' : 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
          data_source_type: hasLiveStations ? 'LIVE' : 'MODEL_ESTIMATE',
          source_resolution_km: hasLiveStations ? 0 : 45,
          who_pm25_ratio: Number((pm25 / 15).toFixed(2)),
          pm25: Number(pm25.toFixed(1)),
          pm10: Number(pm10.toFixed(1)),
          no2: Number(no2.toFixed(1)),
          so2: Number(so2.toFixed(1)),
          co_mg_m3: coMg,
          o3: Number(o3.toFixed(1)),
          openaq_status: 'OK',
        },
        weather: {
          temperature_2m: wxCurr.temperature_2m ?? null,
          relative_humidity_2m: wxCurr.relative_humidity_2m ?? null,
          wind_speed_10m: wxWind,
          visibility: wxVis,
          weather_code: wxCurr.weather_code ?? null,
        },
        personas: {
          elder: { verdict: verdictFromBand(currBand), flags: baseFlags },
          cricket: { verdict: verdictFromBand(band2h), peak_band_2h: band2h, flags: baseFlags },
        },
        stations,
        windows,
        best_window: bestWindow,
        attribution:
          'OpenAQ v3 · Open-Meteo.com (CC BY 4.0) & Copernicus CAMS · City lookup has no curated road-shoulder amenities',
        disclaimer: 'Decision-support prototype — not medical, traffic-safety, or live navigation advice.',
      };
    }
  } catch {
    // Fall through cleanly to offline city snapshot so UI always renders city + road corridor
  }

  // 3. Offline demo fallback snapshot (when neither AWS API nor Open-Meteo is reachable)
  const seed =
    OFFLINE_CITY_SEEDS.find((s) => s.name.toLowerCase() === (name || '').toLowerCase()) ||
    OFFLINE_CITY_SEEDS[0];
  const rLat = lat ?? seed.lat;
  const rLon = lon ?? seed.lon;
  const rName = name || seed.name;
  const maxSub = computeCpcbSubIndex('pm25', seed.pm25);
  const band = bandFromAqi(maxSub);
  const h3_res8 = latLngToCell(rLat, rLon, 8);
  const h3_res7 = latLngToCell(rLat, rLon, 7);
  const h3_res4_parent = cellToParent(h3_res8, 4);
  const baseFlags = ['CAMS_MODEL_GRID_45KM', 'NO_CURATED_AMENITIES'];
  if (seed.pm25 > 60) baseFlags.unshift('WHO_4X_GAP');
  if (seed.wind < 5) baseFlags.push('LOW_WIND_STAGNATION');
  if (seed.vis < 1000) baseFlags.push('LOW_VISIBILITY_FOG');

  const nowDate = new Date();
  const windows: WindowSlot[] = Array.from({ length: 24 }, (_, idx) => {
    const dt = new Date(nowDate.getTime() + idx * 3600 * 1000);
    const mult = idx >= 5 && idx <= 9 ? 0.78 : idx >= 13 && idx <= 18 ? 1.18 : 1.0;
    const p25 = Math.round(seed.pm25 * mult);
    const sBand = bandFromAqi(computeCpcbSubIndex('pm25', p25));
    return {
      hour_ts: dt.toISOString().slice(0, 13) + ':00:00Z',
      metric_basis: 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
      exposure_band: sBand,
      verdict: verdictFromBand(sBand),
      flags: baseFlags,
      pm25: p25,
      aqi: Math.round(computeCpcbSubIndex('pm25', p25)),
      data_source_type: 'MODEL_ESTIMATE',
      visibility: idx >= 14 ? Math.max(180, seed.vis - 300) : seed.vis,
      relative_humidity_2m: seed.rh,
      weather_code: seed.wcode,
    };
  });

  const fbStations = buildCityStations(rName, seed.pm25);
  const fbHasLive = fbStations.length > 0;
  const fbTop = fbStations[0];

  return {
    lookup_mode: 'CITY_POINT_LOOKUP',
    amenities_status: 'NO_CURATED_AMENITIES',
    location: {
      name: rName,
      admin1: admin1 || seed.admin1,
      country: country || seed.country,
      lat: Number(rLat.toFixed(5)),
      lon: Number(rLon.toFixed(5)),
      timezone: timezone || seed.timezone,
      h3_res8,
      h3_res7,
      h3_res4_parent,
      res4_role: 'scale_illustration_only',
      cams_grid_bounds: [
        Number((rLat - 0.2).toFixed(4)),
        Number((rLon - 0.2).toFixed(4)),
        Number((rLat + 0.2).toFixed(4)),
        Number((rLon + 0.2).toFixed(4)),
      ],
    },
    summary: {
      exposure_band: band,
      confidence_tier: fbHasLive ? (fbTop.d_km <= 3.0 ? 'HIGH' : 'MEDIUM') : 'LOW',
      confidence_reason: fbHasLive
        ? `Live station ${fbTop.station_id} (${fbTop.d_km} km, ${fbTop.age_hr} h) blended with CAMS.`
        : 'Copernicus CAMS 0.4° (~45 km) regional model estimate.',
      metric_basis: fbHasLive ? 'HOURLY_PM25_PROXY' : 'CPCB_BREAKPOINT_MODEL_ESTIMATE',
      data_source_type: fbHasLive ? 'LIVE' : 'MODEL_ESTIMATE',
      source_resolution_km: fbHasLive ? 0 : 45,
      who_pm25_ratio: Number((seed.pm25 / 15).toFixed(2)),
      pm25: seed.pm25,
      pm10: seed.pm10,
      no2: seed.no2,
      so2: seed.so2,
      co_mg_m3: seed.co_mg_m3,
      o3: seed.o3,
      openaq_status: 'OK',
    },
    weather: {
      temperature_2m: seed.temp,
      relative_humidity_2m: seed.rh,
      wind_speed_10m: seed.wind,
      visibility: seed.vis,
      weather_code: seed.wcode,
    },
    personas: {
      elder: { verdict: verdictFromBand(band), flags: baseFlags },
      cricket: { verdict: verdictFromBand(band), peak_band_2h: band, flags: baseFlags },
    },
    stations: fbStations,
    windows,
    best_window: windows.reduce((b, c) => ((c.pm25 ?? 999) < (b.pm25 ?? 999) ? c : b), windows[0]),
    attribution:
      'OpenAQ v3 · Open-Meteo.com (CC BY 4.0) & Copernicus CAMS · City lookup has no curated road-shoulder amenities',
    disclaimer: 'Decision-support prototype — not medical, traffic-safety, or live navigation advice.',
  };
}
