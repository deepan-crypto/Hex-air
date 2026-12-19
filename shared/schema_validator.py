"""Schema validation, quarantine classification, CO/gas unit normalization, and replay coercion."""

from __future__ import annotations

import hashlib
import math
import re
from datetime import datetime, timezone
from typing import Any

from shared.models import LATE_ARRIVAL_THRESHOLD_MIN, QuarantineReason

# Standard-state (25 C, 1 atm => molar volume 24.45 L/mol) molecular weights (g/mol).
MOLAR_MASS_G_MOL: dict[str, float] = {
    "co": 28.01,
    "no2": 46.0055,
    "so2": 64.066,
    "o3": 47.998,
    "nh3": 17.031,
}
MOLAR_VOLUME_25C_1ATM_L = 24.45

PARAMETER_ALIASES: dict[str, str] = {
    "pm25": "pm25",
    "pm2.5": "pm25",
    "pm2_5": "pm25",
    "pm10": "pm10",
    "no2": "no2",
    "nitrogen_dioxide": "no2",
    "so2": "so2",
    "sulphur_dioxide": "so2",
    "sulfur_dioxide": "so2",
    "co": "co",
    "carbon_monoxide": "co",
    "o3": "o3",
    "ozone": "o3",
    "nh3": "nh3",
    "ammonia": "nh3",
    "pb": "pb",
    "lead": "pb",
}

GAS_POLLUTANTS = frozenset({"co", "no2", "so2", "o3", "nh3"})
PARTICULATE_POLLUTANTS = frozenset({"pm25", "pm10", "pb"})

_UG_UNITS = frozenset({"ug/m3", "ug/m³", "ug/m^3", "µg/m3", "µg/m³", "µg/m^3", "μg/m3", "μg/m³", "ugm3"})
_MG_UNITS = frozenset({"mg/m3", "mg/m³", "mg/m^3", "mgm3"})
_PPM_UNITS = frozenset({"ppm"})
_PPB_UNITS = frozenset({"ppb"})

_COERCIBLE_VALUE_RE = re.compile(
    r"^\s*([+-]?\d+(?:\.\d+)?)\s*(ug(?:/m[3³\^3]*)?|µg(?:/m[3³\^3]*)?|μg(?:/m[3³\^3]*)?|mg(?:/m[3³\^3]*)?|ppm|ppb)?\s*$",
    re.IGNORECASE,
)


def parse_utc_timestamp(ts: Any) -> datetime | None:
    """Parse an ISO-8601 timestamp into an aware UTC datetime, or return None."""
    if not isinstance(ts, str) or not ts.strip():
        return None
    raw = ts.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def format_utc_iso(dt: datetime) -> str:
    """Format an aware UTC datetime consistently."""
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def compute_event_id(source: str, station_or_grid_id: str, parameter: str, event_ts_iso: str) -> str:
    """Compute a deterministic SHA-256 event_id for idempotent deduplication."""
    payload = f"{source}|{station_or_grid_id}|{parameter}|{event_ts_iso}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _normalize_parameter(raw_param: Any) -> str:
    if not isinstance(raw_param, str):
        return ""
    key = raw_param.strip().lower().replace(" ", "_")
    return PARAMETER_ALIASES.get(key, key)


def _normalize_unit_token(raw_unit: Any) -> str:
    if not isinstance(raw_unit, str):
        return ""
    token = raw_unit.strip().lower().replace(" ", "")
    if token in {"ug", "µg", "μg"}:
        return "ug/m3"
    if token == "mg":
        return "mg/m3"
    if token in _UG_UNITS:
        return "ug/m3"
    if token in _MG_UNITS:
        return "mg/m3"
    if token in _PPM_UNITS:
        return "ppm"
    if token in _PPB_UNITS:
        return "ppb"
    return token


def _convert_concentration(parameter: str, raw_val: float, raw_unit: str) -> tuple[float | None, str | None]:
    """Convert raw value and explicit unit into canonical CPCB units (mg/m3 for CO, ug/m3 for others)."""
    norm_unit = _normalize_unit_token(raw_unit)

    if parameter == "co":
        if not norm_unit:
            return None, None
        if norm_unit == "mg/m3":
            return round(raw_val, 6), "mg/m3"
        if norm_unit == "ug/m3":
            return round(raw_val / 1000.0, 6), "mg/m3"
        if norm_unit == "ppm":
            mw = MOLAR_MASS_G_MOL["co"]
            return round(raw_val * (mw / MOLAR_VOLUME_25C_1ATM_L), 6), "mg/m3"
        if norm_unit == "ppb":
            mw = MOLAR_MASS_G_MOL["co"]
            return round(raw_val * (mw / MOLAR_VOLUME_25C_1ATM_L) / 1000.0, 6), "mg/m3"
        return None, None

    if parameter in GAS_POLLUTANTS:
        if not norm_unit:
            return None, None
        mw = MOLAR_MASS_G_MOL[parameter]
        if norm_unit == "ug/m3":
            return round(raw_val, 6), "ug/m3"
        if norm_unit == "mg/m3":
            return round(raw_val * 1000.0, 6), "ug/m3"
        if norm_unit == "ppm":
            return round(raw_val * (mw / MOLAR_VOLUME_25C_1ATM_L) * 1000.0, 6), "ug/m3"
        if norm_unit == "ppb":
            return round(raw_val * (mw / MOLAR_VOLUME_25C_1ATM_L), 6), "ug/m3"
        return None, None

    # Particulates (pm25, pm10, pb) or unknown pollutant
    if not norm_unit:
        if parameter in PARTICULATE_POLLUTANTS:
            return round(raw_val, 6), "ug/m3"
        return None, None
    if norm_unit == "ug/m3":
        return round(raw_val, 6), "ug/m3"
    if norm_unit == "mg/m3":
        return round(raw_val * 1000.0, 6), "ug/m3"
    return None, None


def _quarantine(
    record: dict[str, Any],
    reason: QuarantineReason,
    detail: str,
    ingest_ts_iso: str,
    recoverable: bool = False,
) -> tuple[None, dict[str, Any]]:
    return None, {
        "reason": reason.value,
        "detail": detail,
        "recoverable": recoverable,
        "ingest_ts": ingest_ts_iso,
        "raw_record": dict(record),
    }


def validate_observation(
    record: dict[str, Any],
    enable_unit_coercion: bool = False,
    ingest_ts: str | None = None,
    known_stations: set[str] | None = None,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """Validate and normalize one observation dict; never raises on malformed records."""
    now_dt = parse_utc_timestamp(ingest_ts) if ingest_ts else datetime.now(timezone.utc)
    if now_dt is None:
        now_dt = datetime.now(timezone.utc)
    ingest_ts_iso = format_utc_iso(now_dt)

    if not isinstance(record, dict):
        return _quarantine({"raw": str(record)}, QuarantineReason.BAD_UNIT_FORMAT, "Record must be a mapping", ingest_ts_iso)

    # 1. Scale isolation (reject US EPA or any non-CPCB AQI scale)
    aqi_scale = record.get("aqi_scale") or record.get("scale")
    if isinstance(aqi_scale, str) and aqi_scale.strip():
        scale_lower = aqi_scale.strip().lower()
        if "us_epa" in scale_lower or "epa" in scale_lower or scale_lower not in {"cpcb", "cpcb_naqi", "raw"}:
            return _quarantine(
                record,
                QuarantineReason.UNSUPPORTED_AQI_SCALE,
                f"Unsupported AQI scale: {aqi_scale}",
                ingest_ts_iso,
            )

    # 2. Event timestamp
    raw_event_ts = record.get("event_ts") or record.get("timestamp")
    event_dt = parse_utc_timestamp(raw_event_ts)
    if event_dt is None:
        return _quarantine(record, QuarantineReason.MISSING_EVENT_TS, "Missing or invalid event_ts", ingest_ts_iso)
    event_ts_iso = format_utc_iso(event_dt)

    # 3. Coordinates
    raw_lat = record.get("lat") if "lat" in record else record.get("latitude")
    raw_lon = record.get("lon") if "lon" in record else record.get("longitude")
    if raw_lat is None or raw_lon is None or isinstance(raw_lat, bool) or isinstance(raw_lon, bool):
        return _quarantine(record, QuarantineReason.MISSING_COORDS, "Missing lat/lon coordinates", ingest_ts_iso)
    try:
        lat = float(raw_lat)
        lon = float(raw_lon)
    except (TypeError, ValueError):
        return _quarantine(record, QuarantineReason.MISSING_COORDS, "Non-numeric lat/lon coordinates", ingest_ts_iso)

    if not (math.isfinite(lat) and math.isfinite(lon)) or lat < -90.0 or lat > 90.0 or lon < -180.0 or lon > 180.0:
        return _quarantine(
            record,
            QuarantineReason.OUT_OF_RANGE_COORDS,
            f"Coordinates out of range: lat={lat}, lon={lon}",
            ingest_ts_iso,
        )

    # 4. Station / grid identity
    station_id = record.get("station_or_grid_id") or record.get("station_id") or record.get("grid_id")
    if not isinstance(station_id, str) or not station_id.strip():
        return _quarantine(record, QuarantineReason.UNKNOWN_STATION, "Missing station_or_grid_id", ingest_ts_iso)
    station_clean = station_id.strip()
    if station_clean.upper() in {"UNKNOWN", "UNKNOWN_STATION", "N/A"}:
        return _quarantine(record, QuarantineReason.UNKNOWN_STATION, f"Unknown station: {station_clean}", ingest_ts_iso)
    if known_stations is not None and record.get("data_source_type", "LIVE") == "LIVE" and station_clean not in known_stations:
        return _quarantine(
            record,
            QuarantineReason.UNKNOWN_STATION,
            f"Station '{station_clean}' not in known_stations registry",
            ingest_ts_iso,
        )

    # 5. Parameter & value / unit inspection
    parameter = _normalize_parameter(record.get("parameter"))
    if not parameter:
        return _quarantine(record, QuarantineReason.BAD_UNIT_FORMAT, "Missing parameter name", ingest_ts_iso)

    raw_val_field = record.get("value") if "value" in record else record.get("concentration")
    if raw_val_field is None or isinstance(raw_val_field, bool):
        return _quarantine(record, QuarantineReason.BAD_UNIT_FORMAT, "Missing observation value", ingest_ts_iso)

    explicit_unit = record.get("unit") or record.get("units") or ""
    inferred_unit = ""
    numeric_val: float | None = None

    if isinstance(raw_val_field, (int, float)):
        numeric_val = float(raw_val_field)
        if not math.isfinite(numeric_val):
            return _quarantine(record, QuarantineReason.BAD_UNIT_FORMAT, "Non-finite observation value", ingest_ts_iso)
    elif isinstance(raw_val_field, str):
        stripped = raw_val_field.strip()
        try:
            numeric_val = float(stripped)
            if not math.isfinite(numeric_val):
                return _quarantine(record, QuarantineReason.BAD_UNIT_FORMAT, "Non-finite observation value", ingest_ts_iso)
        except ValueError:
            match = _COERCIBLE_VALUE_RE.match(stripped)
            if match:
                parsed_num = float(match.group(1))
                inferred_unit = match.group(2) or ""
                if parsed_num < 0:
                    return _quarantine(
                        record,
                        QuarantineReason.NEGATIVE_CONCENTRATION,
                        f"Negative concentration: {raw_val_field}",
                        ingest_ts_iso,
                    )
                if not enable_unit_coercion:
                    return _quarantine(
                        record,
                        QuarantineReason.BAD_UNIT_FORMAT,
                        f"Unparsed unit string '{raw_val_field}' (coercion disabled)",
                        ingest_ts_iso,
                        recoverable=True,
                    )
                numeric_val = parsed_num
            else:
                return _quarantine(
                    record,
                    QuarantineReason.BAD_UNIT_FORMAT,
                    f"Corrupt value format: '{raw_val_field}'",
                    ingest_ts_iso,
                )
    else:
        return _quarantine(record, QuarantineReason.BAD_UNIT_FORMAT, f"Unsupported value type: {type(raw_val_field).__name__}", ingest_ts_iso)

    if numeric_val < 0:
        return _quarantine(
            record,
            QuarantineReason.NEGATIVE_CONCENTRATION,
            f"Negative concentration: {numeric_val}",
            ingest_ts_iso,
        )

    effective_unit = explicit_unit if (isinstance(explicit_unit, str) and explicit_unit.strip()) else inferred_unit
    converted_val, canonical_unit = _convert_concentration(parameter, numeric_val, effective_unit)
    if converted_val is None or canonical_unit is None:
        return _quarantine(
            record,
            QuarantineReason.BAD_UNIT_FORMAT,
            f"Missing or unrecognized unit '{effective_unit}' for parameter '{parameter}'",
            ingest_ts_iso,
        )

    source = str(record.get("source") or record.get("data_source_type") or "openaq").strip()
    data_source_type = str(record.get("data_source_type") or "LIVE").strip()
    lag_minutes = round((now_dt - event_dt).total_seconds() / 60.0, 2)
    is_late_arrival = lag_minutes > LATE_ARRIVAL_THRESHOLD_MIN
    event_id = compute_event_id(source, station_clean, parameter, event_ts_iso)

    normalized: dict[str, Any] = {
        "event_id": event_id,
        "source": source,
        "data_source_type": data_source_type,
        "station_or_grid_id": station_clean,
        "station_name": record.get("station_name") or station_clean,
        "lat": round(lat, 6),
        "lon": round(lon, 6),
        "parameter": parameter,
        "value": converted_val,
        "unit": canonical_unit,
        "raw_value": raw_val_field,
        "raw_unit": effective_unit or canonical_unit,
        "event_ts": event_ts_iso,
        "ingest_ts": ingest_ts_iso,
        "lag_minutes": lag_minutes,
        "is_late_arrival": is_late_arrival,
        "dt": event_ts_iso[:10],
        "unit_coerced": bool(inferred_unit and enable_unit_coercion),
    }

    # Preserve optional provenance/snapped model metadata when present
    for optional_key in (
        "source_resolution_km",
        "returned_lat",
        "returned_lon",
        "requested_lat",
        "requested_lon",
        "attribution",
        "wind_speed_10m",
        "visibility",
        "temperature_2m",
        "relative_humidity_2m",
        "weather_code",
    ):
        if optional_key in record and record[optional_key] is not None:
            normalized[optional_key] = record[optional_key]

    return normalized, None
