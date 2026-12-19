"""Live read-only "Check Any City" geocoding, OpenAQ v3 radius lookup, and Open-Meteo CAMS evaluation."""

from __future__ import annotations

import os
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from typing import Any

from shared.confidence_ranker import (
    assess_ground_confidence,
    compute_cams_grid_bounds,
    haversine_km,
    index_ground_h3,
)
from shared.cpcb_naqi import compute_naqi
from shared.models import (
    ConfidenceTier,
    DataSourceType,
    MAX_OBSERVATION_AGE_HR,
    MetricBasis,
    Persona,
    WHO_24H_PM25_GUIDELINE,
)
from shared.persona_rules import evaluate_persona_verdict, scan_24h_windows
from shared.schema_validator import (
    PARAMETER_ALIASES,
    _convert_concentration,
    format_utc_iso,
    parse_utc_timestamp,
)
from shared.sources import (
    OPEN_METEO_AQ_URL,
    OPEN_METEO_WEATHER_URL,
    _http_get_json,
    _openaq_get_with_failover,
)

OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
EXPLORE_CACHE_TTL_S = 300.0
_EXPLORE_CACHE: dict[tuple[float, float, str], tuple[float, dict[str, Any]]] = {}

_OPEN_METEO_PARAM_MAP: dict[str, str] = {
    "pm2_5": "pm25",
    "pm10": "pm10",
    "nitrogen_dioxide": "no2",
    "sulphur_dioxide": "so2",
    "carbon_monoxide": "co",
    "ozone": "o3",
}


def clear_explore_cache() -> None:
    """Reset the in-memory Lambda TTL cache (used primarily in unit tests)."""
    _EXPLORE_CACHE.clear()


def search_cities(query: str, count: int = 5, timeout_s: float = 5.0) -> list[dict[str, Any]]:
    """Query Open-Meteo Geocoding API and normalize city autocomplete candidates."""
    cleaned = query.strip()
    if len(cleaned) < 2:
        raise ValueError("Search query must be at least 2 characters.")

    params = urllib.parse.urlencode(
        {
            "name": cleaned,
            "count": max(1, min(10, int(count))),
            "language": "en",
            "format": "json",
        }
    )
    data = _http_get_json(f"{OPEN_METEO_GEOCODE_URL}?{params}", timeout_s=timeout_s)
    results = []
    for item in data.get("results") or []:
        lat = item.get("latitude")
        lon = item.get("longitude")
        if lat is None or lon is None:
            continue
        results.append(
            {
                "name": item.get("name"),
                "admin1": item.get("admin1"),
                "country": item.get("country"),
                "country_code": item.get("country_code"),
                "lat": round(float(lat), 5),
                "lon": round(float(lon), 5),
                "timezone": item.get("timezone") or "UTC",
                "elevation": item.get("elevation"),
            }
        )
    return results


def _fetch_openaq_near_point(
    lat: float,
    lon: float,
    now_dt: datetime,
    primary_key: str | None = None,
    backup_key: str | None = None,
    max_stations: int = 3,
    timeout_s: float = 4.0,
) -> tuple[list[dict[str, Any]], str]:
    """
    Query OpenAQ v3 /locations strictly by coordinates + radius<=25000m (never bbox)
    and fetch /latest for up to the 3 nearest stations with metadata-driven unit conversion.
    """
    p_key = (primary_key if primary_key is not None else os.environ.get("OPENAQ_API_KEY", "")).strip()
    b_key = (backup_key if backup_key is not None else os.environ.get("OPENAQ_API_KEY_BACKUP", "")).strip()
    if not p_key and not b_key:
        return [], "UNAVAILABLE_OR_NO_KEY"

    active_key = p_key or b_key
    alt_key = b_key if active_key == p_key else ""
    failed_over = active_key == b_key and not p_key

    path = f"/locations?coordinates={lat:.4f},{lon:.4f}&radius=25000&parameters_id=2&limit=5"
    try:
        loc_resp, used = _openaq_get_with_failover(
            path,
            primary_key=active_key,
            backup_key=alt_key,
            timeout_s=timeout_s,
        )
        if used == "backup" and alt_key:
            active_key = alt_key
            alt_key = ""
            failed_over = True
    except Exception:
        return [], "UNAVAILABLE_OR_NO_KEY"

    candidates: list[tuple[float, dict[str, Any]]] = []
    for loc in loc_resp.get("results") or []:
        coords = loc.get("coordinates") or {}
        st_lat = coords.get("latitude")
        st_lon = coords.get("longitude")
        if st_lat is None or st_lon is None:
            continue
        d_km = haversine_km(lat, lon, float(st_lat), float(st_lon))
        candidates.append((d_km, loc))

    candidates.sort(key=lambda item: item[0])
    nearest_locs = candidates[:max_stations]
    if not nearest_locs:
        return [], "OK_BACKUP_KEY" if failed_over else "OK"

    stations: list[dict[str, Any]] = []
    for d_km, loc in nearest_locs:
        loc_id = loc.get("id")
        if loc_id is None:
            continue
        coords = loc.get("coordinates") or {}
        st_lat = float(coords["latitude"])
        st_lon = float(coords["longitude"])
        station_id = f"openaq-{loc_id}"
        loc_name = str(loc.get("name") or station_id)

        sensor_meta: dict[int, tuple[str, str]] = {}
        for sensor in loc.get("sensors") or []:
            sid = sensor.get("id")
            p_obj = sensor.get("parameter") or {}
            p_name = str(p_obj.get("name") or "").strip().lower()
            p_units = str(p_obj.get("units") or "").strip()
            norm_param = PARAMETER_ALIASES.get(p_name)
            if sid is not None and norm_param in {"pm25", "pm10", "no2", "so2", "co", "o3"}:
                sensor_meta[int(sid)] = (norm_param, p_units)

        if not sensor_meta:
            continue

        try:
            latest_resp, used = _openaq_get_with_failover(
                f"/locations/{loc_id}/latest",
                primary_key=active_key,
                backup_key=alt_key,
                timeout_s=timeout_s,
            )
            if used == "backup" and alt_key:
                active_key = alt_key
                alt_key = ""
                failed_over = True
        except Exception:
            continue

        pollutants: dict[str, float] = {}
        units_by_param: dict[str, str] = {}
        freshest_dt: datetime | None = None
        freshest_iso: str | None = None

        for row in latest_resp.get("results") or []:
            sid = row.get("sensorsId")
            if sid is None or int(sid) not in sensor_meta:
                continue
            norm_param, unit = sensor_meta[int(sid)]
            raw_val = row.get("value")
            if raw_val is None:
                continue
            try:
                num_val = float(raw_val)
            except (TypeError, ValueError):
                continue
            if num_val < 0:
                continue

            conv_val, canon_unit = _convert_concentration(norm_param, num_val, unit)
            if conv_val is None or canon_unit is None:
                continue

            dt_obj = row.get("datetime") or {}
            ev_ts = dt_obj.get("utc") or dt_obj.get("local")
            parsed_ev = parse_utc_timestamp(ev_ts)
            if parsed_ev is not None:
                if freshest_dt is None or parsed_ev > freshest_dt:
                    freshest_dt = parsed_ev
                    freshest_iso = format_utc_iso(parsed_ev)

            pollutants[norm_param] = conv_val
            units_by_param[norm_param] = canon_unit

        age_hr: float | None = None
        if freshest_dt is not None:
            age_hr = round(max(0.0, (now_dt - freshest_dt).total_seconds() / 3600.0), 2)

        stations.append(
            {
                "name": loc_name,
                "station_id": station_id,
                "lat": st_lat,
                "lon": st_lon,
                "d_km": round(d_km, 2),
                "age_hr": age_hr,
                "pm25": pollutants.get("pm25"),
                "last_updated_utc": freshest_iso,
                "unit": units_by_param.get("pm25", "ug/m3"),
                "pollutants": pollutants,
                "units": units_by_param,
            }
        )

    status = "OK_BACKUP_KEY" if failed_over else "OK"
    return stations, status


def _fetch_open_meteo_city_feeds(lat: float, lon: float, timeout_s: float = 8.0) -> tuple[dict[str, Any], dict[str, Any]]:
    """Fetch Open-Meteo CAMS current+hourly AQ (never US/EU AQI) and Weather Forecast."""
    aq_params = urllib.parse.urlencode(
        {
            "latitude": lat,
            "longitude": lon,
            "domains": "cams_global",
            "current": "pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,ozone",
            "hourly": "pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,carbon_monoxide,ozone",
            "past_days": 1,
            "forecast_days": 2,
            "timezone": "UTC",
        }
    )
    wx_params = urllib.parse.urlencode(
        {
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,visibility,weather_code",
            "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m,visibility,weather_code",
            "forecast_days": 2,
            "timezone": "UTC",
        }
    )
    aq_data = _http_get_json(f"{OPEN_METEO_AQ_URL}?{aq_params}", timeout_s=timeout_s)
    wx_data = _http_get_json(f"{OPEN_METEO_WEATHER_URL}?{wx_params}", timeout_s=timeout_s)
    return aq_data, wx_data


def _convert_open_meteo_pollutants(raw_map: dict[str, Any], unit_map: dict[str, Any]) -> dict[str, float]:
    out: dict[str, float] = {}
    for api_field, norm_param in _OPEN_METEO_PARAM_MAP.items():
        raw_val = raw_map.get(api_field)
        if raw_val is None:
            continue
        try:
            num_val = float(raw_val)
        except (TypeError, ValueError):
            continue
        if num_val < 0:
            continue
        unit = str(unit_map.get(api_field) or "ug/m3")
        conv_val, _ = _convert_concentration(norm_param, num_val, unit)
        if conv_val is not None:
            out[norm_param] = round(conv_val, 4)
    return out


def _dedupe_flags(flags: list[str]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for f in flags:
        if f not in seen:
            seen.add(f)
            ordered.append(f)
    return ordered


def explore_city_point(
    city: str | None = None,
    persona: str = Persona.ELDER.value,
    lat: float | None = None,
    lon: float | None = None,
    label: str | None = None,
    admin1: str | None = None,
    country: str | None = None,
    tz_name: str | None = None,
    now_dt: datetime | None = None,
    use_cache: bool = True,
) -> dict[str, Any]:
    """
    Evaluate real-time air quality & weather for an arbitrary city or lat/lon point
    using HexAir's exact CPCB, H3 v4, confidence, and Elder/Cricket rule modules.
    """
    persona_norm = (persona or Persona.ELDER.value).strip().lower()
    if persona_norm not in (Persona.ELDER.value, Persona.CRICKET.value):
        raise ValueError("persona must be 'elder' or 'cricket'")

    resolved_name = (label or city or "").strip()
    resolved_admin1 = admin1
    resolved_country = country
    resolved_tz = tz_name or "UTC"

    if lat is not None and lon is not None:
        resolved_lat = float(lat)
        resolved_lon = float(lon)
        if not (-90.0 <= resolved_lat <= 90.0) or not (-180.0 <= resolved_lon <= 180.0):
            raise ValueError("Coordinates out of range: lat must be in [-90, 90], lon in [-180, 180].")
        if not resolved_name:
            resolved_name = f"{resolved_lat:.3f}, {resolved_lon:.3f}"
    else:
        if not city or not city.strip():
            raise ValueError("city or lat/lon query parameter is required")
        matches = search_cities(city.strip(), count=1)
        if not matches:
            raise LookupError(f"City not found: {city.strip()}")
        best = matches[0]
        resolved_lat = float(best["lat"])
        resolved_lon = float(best["lon"])
        if not (-90.0 <= resolved_lat <= 90.0) or not (-180.0 <= resolved_lon <= 180.0):
            raise ValueError("Geocoded coordinates out of range.")
        resolved_name = str(label or best["name"] or city.strip())
        resolved_admin1 = resolved_admin1 or best.get("admin1")
        resolved_country = resolved_country or best.get("country")
        resolved_tz = tz_name or str(best.get("timezone") or "UTC")

    cache_key = (round(resolved_lat, 3), round(resolved_lon, 3), persona_norm)
    now_mono = time.monotonic()
    if use_cache and cache_key in _EXPLORE_CACHE:
        ts_cached, payload = _EXPLORE_CACHE[cache_key]
        if (now_mono - ts_cached) < EXPLORE_CACHE_TTL_S:
            return payload

    ref_dt = (now_dt or datetime.now(timezone.utc)).astimezone(timezone.utc)

    # Step B + C: External API calls (OpenAQ graceful failover + Open-Meteo CAMS & Weather)
    stations, openaq_status = _fetch_openaq_near_point(resolved_lat, resolved_lon, now_dt=ref_dt)
    aq_data, wx_data = _fetch_open_meteo_city_feeds(resolved_lat, resolved_lon)

    snapped_lat = float(aq_data.get("latitude", resolved_lat))
    snapped_lon = float(aq_data.get("longitude", resolved_lon))
    cams_bounds = compute_cams_grid_bounds(snapped_lat, snapped_lon)
    h3_meta = index_ground_h3(resolved_lat, resolved_lon)

    # Weather by timestamp & current snapshot
    wx_hourly = wx_data.get("hourly") or {}
    wx_times = wx_hourly.get("time") or []
    wx_by_ts: dict[str, dict[str, Any]] = {}
    for idx, ts_str in enumerate(wx_times):
        iso_ts = f"{ts_str}:00Z" if len(ts_str) == 16 else ts_str
        wx_by_ts[iso_ts] = {
            "temperature_2m": (wx_hourly.get("temperature_2m") or [])[idx] if idx < len(wx_hourly.get("temperature_2m") or []) else None,
            "relative_humidity_2m": (wx_hourly.get("relative_humidity_2m") or [])[idx] if idx < len(wx_hourly.get("relative_humidity_2m") or []) else None,
            "wind_speed_10m": (wx_hourly.get("wind_speed_10m") or [])[idx] if idx < len(wx_hourly.get("wind_speed_10m") or []) else None,
            "visibility": (wx_hourly.get("visibility") or [])[idx] if idx < len(wx_hourly.get("visibility") or []) else None,
            "weather_code": (wx_hourly.get("weather_code") or [])[idx] if idx < len(wx_hourly.get("weather_code") or []) else None,
        }

    wx_curr_raw = wx_data.get("current") or {}
    current_hour_iso = ref_dt.replace(minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")
    fallback_wx_hour = wx_by_ts.get(current_hour_iso) or {}
    weather_current = {
        "temperature_2m": wx_curr_raw.get("temperature_2m", fallback_wx_hour.get("temperature_2m")),
        "relative_humidity_2m": wx_curr_raw.get("relative_humidity_2m", fallback_wx_hour.get("relative_humidity_2m")),
        "wind_speed_10m": wx_curr_raw.get("wind_speed_10m", fallback_wx_hour.get("wind_speed_10m")),
        "visibility": wx_curr_raw.get("visibility", fallback_wx_hour.get("visibility")),
        "weather_code": wx_curr_raw.get("weather_code", fallback_wx_hour.get("weather_code")),
    }

    # AQ hourly series (Open-Meteo CAMS)
    aq_hourly = aq_data.get("hourly") or {}
    aq_hourly_units = aq_data.get("hourly_units") or {}
    aq_times = aq_hourly.get("time") or []

    parsed_hourly: list[dict[str, Any]] = []
    for idx, ts_str in enumerate(aq_times):
        iso_ts = f"{ts_str}:00Z" if len(ts_str) == 16 else ts_str
        row_raw = {
            api_field: (aq_hourly.get(api_field) or [])[idx]
            for api_field in _OPEN_METEO_PARAM_MAP
            if idx < len(aq_hourly.get(api_field) or [])
        }
        slot_pollutants = _convert_open_meteo_pollutants(row_raw, aq_hourly_units)
        naqi_slot = compute_naqi(slot_pollutants, data_source_type=DataSourceType.MODEL_ESTIMATE.value)
        wx_slot = wx_by_ts.get(iso_ts, weather_current)
        parsed_hourly.append(
            {
                "hour_ts": iso_ts,
                "metric_basis": naqi_slot["metric_basis"],
                "exposure_band": naqi_slot["exposure_band"],
                "pm25": slot_pollutants.get("pm25"),
                "aqi": naqi_slot["overall_aqi"],
                "confidence_tier": ConfidenceTier.LOW.value,
                "data_source_type": DataSourceType.MODEL_ESTIMATE.value,
                "visibility": wx_slot.get("visibility"),
                "wind_speed_10m": wx_slot.get("wind_speed_10m"),
                "pollutants": slot_pollutants,
            }
        )

    # Filter upcoming 24h starting from current UTC hour (or tail 24h if forecast timestamps precede ref_dt)
    upcoming_slots = [s for s in parsed_hourly if str(s["hour_ts"]) >= current_hour_iso][:24]
    if not upcoming_slots:
        upcoming_slots = parsed_hourly[-24:]

    # Current CAMS snapshot pollutants
    aq_curr_raw = aq_data.get("current") or {}
    aq_curr_units = aq_data.get("current_units") or aq_hourly_units
    cams_current = _convert_open_meteo_pollutants(aq_curr_raw, aq_curr_units)
    if not cams_current and upcoming_slots:
        cams_current = dict(upcoming_slots[0]["pollutants"])

    # Confidence & source assessment (strictly decoupled from AQI band)
    confidence_sources: list[dict[str, Any]] = []
    for st in stations:
        if st.get("pm25") is not None and st.get("age_hr") is not None and st["age_hr"] <= MAX_OBSERVATION_AGE_HR:
            confidence_sources.append(
                {
                    "station_or_grid_id": st["station_id"],
                    "station_name": st["name"],
                    "data_source_type": DataSourceType.LIVE.value,
                    "lat": st["lat"],
                    "lon": st["lon"],
                    "age_hr": st["age_hr"],
                    "pm25": st["pm25"],
                    "is_multi_pollutant": False,
                }
            )

    if cams_current.get("pm25") is not None:
        confidence_sources.append(
            {
                "station_or_grid_id": f"cams@{snapped_lat:.2f},{snapped_lon:.2f}",
                "station_name": "Copernicus CAMS Global Grid (~45 km)",
                "data_source_type": DataSourceType.MODEL_ESTIMATE.value,
                "lat": snapped_lat,
                "lon": snapped_lon,
                "returned_lat": snapped_lat,
                "returned_lon": snapped_lon,
                "age_hr": 0.5,
                "pm25": cams_current["pm25"],
                "is_multi_pollutant": True,
            }
        )

    conf = assess_ground_confidence(resolved_lat, resolved_lon, confidence_sources)

    # Summary pollutants: live OpenAQ station if primary LIVE, supplemented by CAMS pollutants; never claim 24h CPCB_NAQI_STATION_BASED
    fresh_live_stations = [
        st for st in stations if st.get("pm25") is not None and st.get("age_hr") is not None and st["age_hr"] <= MAX_OBSERVATION_AGE_HR
    ]
    is_live_primary = conf["data_source_type"] == DataSourceType.LIVE.value and bool(fresh_live_stations)

    summary_pollutants: dict[str, float] = dict(cams_current)
    if is_live_primary:
        primary_live = fresh_live_stations[0]
        for k, v in (primary_live.get("pollutants") or {}).items():
            summary_pollutants[k] = v
        # Ensure PM2.5 reflects live snapshot (single snapshot -> HOURLY_PM25_PROXY)
        live_counts = {p: 1 for p in summary_pollutants}
        naqi_res = compute_naqi(summary_pollutants, data_source_type=DataSourceType.LIVE.value, observation_counts=live_counts)
        # Never emit CPCB_NAQI_STATION_BASED from /latest snapshot alone
        metric_basis = (
            MetricBasis.HOURLY_PM25_PROXY.value
            if summary_pollutants.get("pm25") is not None
            else MetricBasis.INSUFFICIENT_FOR_NAQI.value
        )
        exposure_band = naqi_res.get("proxy_exposure_band")
    else:
        naqi_res = compute_naqi(summary_pollutants, data_source_type=DataSourceType.MODEL_ESTIMATE.value)
        metric_basis = naqi_res["metric_basis"]
        exposure_band = naqi_res.get("exposure_band")

    pm25_val = summary_pollutants.get("pm25")
    who_ratio = round(float(pm25_val) / WHO_24H_PM25_GUIDELINE, 2) if pm25_val is not None else None

    # 3h trend from upcoming hourly curve if available
    trend_3h: float | None = None
    if len(parsed_hourly) >= 4:
        now_idx = next((i for i, s in enumerate(parsed_hourly) if s["hour_ts"] >= current_hour_iso), len(parsed_hourly) - 1)
        if now_idx >= 3 and parsed_hourly[now_idx]["pm25"] is not None and parsed_hourly[now_idx - 3]["pm25"] is not None:
            trend_3h = round(float(parsed_hourly[now_idx]["pm25"]) - float(parsed_hourly[now_idx - 3]["pm25"]), 2)

    city_ground_stub = {
        "ground_id": f"city-{h3_meta['h3_res8']}",
        "name": resolved_name,
        "lat": resolved_lat,
        "lon": resolved_lon,
        "seating": True,
        "flat_path": True,
        "has_pitch": True,
        "lighting": True,
    }

    elder_eval = evaluate_persona_verdict(
        ground=city_ground_stub,
        exposure_band=exposure_band,
        confidence_tier=conf["confidence_tier"],
        persona=Persona.ELDER.value,
        weather=weather_current,
        pm25=pm25_val,
        trend_3h=trend_3h,
        data_source_type=conf["data_source_type"],
        is_stale_fallback=any(
            st.get("age_hr") is not None and st["age_hr"] > 6.0 for st in fresh_live_stations
        ),
    )

    band_t0 = exposure_band
    band_t1 = upcoming_slots[1]["exposure_band"] if len(upcoming_slots) > 1 else exposure_band
    cricket_eval = evaluate_persona_verdict(
        ground=city_ground_stub,
        exposure_band=exposure_band,
        confidence_tier=conf["confidence_tier"],
        persona=Persona.CRICKET.value,
        weather=weather_current,
        pm25=pm25_val,
        trend_3h=trend_3h,
        hourly_window_bands=[band_t0, band_t1],
        data_source_type=conf["data_source_type"],
        is_stale_fallback=any(
            st.get("age_hr") is not None and st["age_hr"] > 6.0 for st in fresh_live_stations
        ),
    )

    elder_flags = _dedupe_flags([*elder_eval["flags"], "NO_CURATED_AMENITIES"])
    cricket_flags = _dedupe_flags([*cricket_eval["flags"], "NO_CURATED_AMENITIES"])

    window_scan = scan_24h_windows(upcoming_slots, persona=persona_norm, ground=city_ground_stub)
    windows_out = [
        {
            **slot,
            "flags": _dedupe_flags([*(slot.get("flags") or []), "NO_CURATED_AMENITIES"]),
        }
        for slot in window_scan["slots"]
    ]
    best_window_out = window_scan["best_window"]
    if best_window_out is not None:
        best_window_out = {
            **best_window_out,
            "flags": _dedupe_flags([*(best_window_out.get("flags") or []), "NO_CURATED_AMENITIES"]),
        }

    response = {
        "lookup_mode": "CITY_POINT_LOOKUP",
        "amenities_status": "NO_CURATED_AMENITIES",
        "location": {
            "name": resolved_name,
            "admin1": resolved_admin1,
            "country": resolved_country,
            "lat": round(resolved_lat, 5),
            "lon": round(resolved_lon, 5),
            "timezone": resolved_tz,
            "h3_res8": h3_meta["h3_res8"],
            "h3_res7": h3_meta["h3_res7"],
            "h3_res4_parent": h3_meta["h3_res4_parent"],
            "res4_role": "scale_illustration_only",
            "cams_grid_bounds": cams_bounds,
        },
        "summary": {
            "exposure_band": exposure_band,
            "confidence_tier": conf["confidence_tier"],
            "confidence_reason": conf["confidence_reason"],
            "metric_basis": metric_basis,
            "data_source_type": conf["data_source_type"],
            "source_resolution_km": conf["source_resolution_km"],
            "who_pm25_ratio": who_ratio,
            "pm25": summary_pollutants.get("pm25"),
            "pm10": summary_pollutants.get("pm10"),
            "no2": summary_pollutants.get("no2"),
            "so2": summary_pollutants.get("so2"),
            "co_mg_m3": summary_pollutants.get("co"),
            "o3": summary_pollutants.get("o3"),
            "openaq_status": openaq_status,
        },
        "weather": weather_current,
        "personas": {
            "elder": {
                "verdict": elder_eval["verdict"],
                "flags": elder_flags,
            },
            "cricket": {
                "verdict": cricket_eval["verdict"],
                "peak_band_2h": cricket_eval["evaluated_band"],
                "flags": cricket_flags,
            },
        },
        "stations": [
            {
                "name": st["name"],
                "station_id": st["station_id"],
                "d_km": st["d_km"],
                "age_hr": st["age_hr"],
                "pm25": st["pm25"],
                "last_updated_utc": st["last_updated_utc"],
                "unit": st["unit"],
            }
            for st in stations
        ],
        "windows": windows_out,
        "best_window": best_window_out,
        "attribution": "OpenAQ v3 · Open-Meteo.com (CC BY 4.0) & Copernicus CAMS · City lookup has no curated park/pitch amenities",
        "disclaimer": "Decision-support prototype — not medical advice.",
    }

    if use_cache:
        _EXPLORE_CACHE[cache_key] = (now_mono, response)
    return response
