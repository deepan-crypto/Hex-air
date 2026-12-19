"""Official CPCB NAQI (CUPS/82/2014-15) continuous breakpoints, metric_basis split, and completeness gate."""

from __future__ import annotations

from typing import Any

from shared.models import (
    DataSourceType,
    ExposureBand,
    MetricBasis,
    POLLUTANTS_24H,
    POLLUTANTS_8H,
    WHO_24H_PM25_GUIDELINE,
)

# Printed CPCB CUPS/82/2014-15 tables leave the Severe upper bound open-ended (250+, 430+, etc.).
# We store the linear extrapolation upper caps in one explicit dict matching CPCB's technical calculator
# while retaining `raw_uncapped_sub_index` alongside the reported 500 cap for full auditability.
SEVERE_UPPER_EXTRAPOLATION: dict[str, float] = {
    "pm25": 380.0,
    "pm10": 510.0,
    "no2": 520.0,
    "so2": 2100.0,
    "co": 50.0,
    "o3": 960.0,
    "nh3": 2400.0,
    "pb": 4.5,
}

# Continuous adjacent breakpoints (B_LO, B_HI, I_LO, I_HI) with continuous I_LO/I_HI (0, 50, 100, 200, 300, 400, 500)
# so fractional concentrations (e.g. 30.4 ug/m3 PM2.5 or 1.05 mg/m3 CO) never drop between bands or jump discontinuously.
CPCB_BREAKPOINTS: dict[str, list[tuple[float, float, float, float]]] = {
    "pm25": [
        (0.0, 30.0, 0.0, 50.0),
        (30.0, 60.0, 50.0, 100.0),
        (60.0, 90.0, 100.0, 200.0),
        (90.0, 120.0, 200.0, 300.0),
        (120.0, 250.0, 300.0, 400.0),
        (250.0, SEVERE_UPPER_EXTRAPOLATION["pm25"], 400.0, 500.0),
    ],
    "pm10": [
        (0.0, 50.0, 0.0, 50.0),
        (50.0, 100.0, 50.0, 100.0),
        (100.0, 250.0, 100.0, 200.0),
        (250.0, 350.0, 200.0, 300.0),
        (350.0, 430.0, 300.0, 400.0),
        (430.0, SEVERE_UPPER_EXTRAPOLATION["pm10"], 400.0, 500.0),
    ],
    "no2": [
        (0.0, 40.0, 0.0, 50.0),
        (40.0, 80.0, 50.0, 100.0),
        (80.0, 180.0, 100.0, 200.0),
        (180.0, 280.0, 200.0, 300.0),
        (280.0, 400.0, 300.0, 400.0),
        (400.0, SEVERE_UPPER_EXTRAPOLATION["no2"], 400.0, 500.0),
    ],
    "so2": [
        (0.0, 40.0, 0.0, 50.0),
        (40.0, 80.0, 50.0, 100.0),
        (80.0, 380.0, 100.0, 200.0),
        (380.0, 800.0, 200.0, 300.0),
        (800.0, 1600.0, 300.0, 400.0),
        (1600.0, SEVERE_UPPER_EXTRAPOLATION["so2"], 400.0, 500.0),
    ],
    "co": [
        (0.0, 1.0, 0.0, 50.0),
        (1.0, 2.0, 50.0, 100.0),
        (2.0, 10.0, 100.0, 200.0),
        (10.0, 17.0, 200.0, 300.0),
        (17.0, 34.0, 300.0, 400.0),
        (34.0, SEVERE_UPPER_EXTRAPOLATION["co"], 400.0, 500.0),
    ],
    "o3": [
        (0.0, 50.0, 0.0, 50.0),
        (50.0, 100.0, 50.0, 100.0),
        (100.0, 168.0, 100.0, 200.0),
        (168.0, 208.0, 200.0, 300.0),
        (208.0, 748.0, 300.0, 400.0),
        (748.0, SEVERE_UPPER_EXTRAPOLATION["o3"], 400.0, 500.0),
    ],
    "nh3": [
        (0.0, 200.0, 0.0, 50.0),
        (200.0, 400.0, 50.0, 100.0),
        (400.0, 800.0, 100.0, 200.0),
        (800.0, 1200.0, 200.0, 300.0),
        (1200.0, 1800.0, 300.0, 400.0),
        (1800.0, SEVERE_UPPER_EXTRAPOLATION["nh3"], 400.0, 500.0),
    ],
    "pb": [
        (0.0, 0.5, 0.0, 50.0),
        (0.5, 1.0, 50.0, 100.0),
        (1.0, 2.0, 100.0, 200.0),
        (2.0, 3.0, 200.0, 300.0),
        (3.0, 3.5, 300.0, 400.0),
        (3.5, SEVERE_UPPER_EXTRAPOLATION["pb"], 400.0, 500.0),
    ],
}

CANONICAL_UNITS: dict[str, str] = {
    "pm25": "ug/m3",
    "pm10": "ug/m3",
    "no2": "ug/m3",
    "so2": "ug/m3",
    "co": "mg/m3",
    "o3": "ug/m3",
    "nh3": "ug/m3",
    "pb": "ug/m3",
}


def exposure_band_from_aqi(aqi_value: float | None) -> str | None:
    """Map numeric AQI (0-500) to published CPCB exposure band."""
    if aqi_value is None:
        return None
    if aqi_value <= 50.0:
        return ExposureBand.GOOD.value
    if aqi_value <= 100.0:
        return ExposureBand.SATISFACTORY.value
    if aqi_value <= 200.0:
        return ExposureBand.MODERATE.value
    if aqi_value <= 300.0:
        return ExposureBand.POOR.value
    if aqi_value <= 400.0:
        return ExposureBand.VERY_POOR.value
    return ExposureBand.SEVERE.value


def compute_sub_index(parameter: str, concentration: float) -> dict[str, Any]:
    """Compute CPCB sub-index using continuous linear interpolation; preserves raw uncapped value."""
    param = parameter.strip().lower()
    if param not in CPCB_BREAKPOINTS:
        raise ValueError(f"Unsupported CPCB pollutant: {parameter}")
    if concentration < 0:
        raise ValueError(f"Concentration must be non-negative: {concentration}")

    brackets = CPCB_BREAKPOINTS[param]
    raw_val = 0.0
    matched = False
    for b_lo, b_hi, i_lo, i_hi in brackets:
        if concentration <= b_hi:
            raw_val = i_lo + ((i_hi - i_lo) / (b_hi - b_lo)) * (concentration - b_lo)
            matched = True
            break

    if not matched:
        b_lo, b_hi, i_lo, i_hi = brackets[-1]
        raw_val = i_lo + ((i_hi - i_lo) / (b_hi - b_lo)) * (concentration - b_lo)

    raw_uncapped = round(raw_val, 1)
    capped_sub_index = min(500, int(round(raw_val)))
    # Preserve band fidelity just above exact integer cutoffs (e.g., 50.2 -> 51 if round gave 50)
    if raw_val > 50.0 and capped_sub_index == 50:
        capped_sub_index = 51
    elif raw_val > 100.0 and capped_sub_index == 100:
        capped_sub_index = 101
    elif raw_val > 200.0 and capped_sub_index == 200:
        capped_sub_index = 201
    elif raw_val > 300.0 and capped_sub_index == 300:
        capped_sub_index = 301
    elif raw_val > 400.0 and capped_sub_index == 400:
        capped_sub_index = 401

    result: dict[str, Any] = {
        "parameter": param,
        "concentration": round(concentration, 4),
        "unit": CANONICAL_UNITS[param],
        "sub_index": capped_sub_index,
        "raw_uncapped_sub_index": raw_uncapped,
        "band": exposure_band_from_aqi(raw_val),
    }
    if param == "o3":
        result["o3_avg_window"] = "1h" if concentration >= 209.0 else "8h"
    return result


def compute_naqi(
    pollutant_values: dict[str, float],
    data_source_type: str = DataSourceType.LIVE.value,
    observation_counts: dict[str, int] | None = None,
) -> dict[str, Any]:
    """Compute CPCB sub-indices, overall AQI, exposure band, and strict metric_basis."""
    sub_indices: dict[str, dict[str, Any]] = {}
    for raw_param, val in pollutant_values.items():
        param = raw_param.strip().lower()
        if param in CPCB_BREAKPOINTS and val is not None and val >= 0:
            sub_indices[param] = compute_sub_index(param, float(val))

    pm25_val = float(pollutant_values["pm25"]) if "pm25" in pollutant_values and pollutant_values["pm25"] is not None else None
    who_pm25_ratio = round(pm25_val / WHO_24H_PM25_GUIDELINE, 2) if pm25_val is not None else None
    o3_avg_window = sub_indices["o3"]["o3_avg_window"] if "o3" in sub_indices else None

    if not sub_indices:
        return {
            "status": "INSUFFICIENT_FOR_NAQI",
            "metric_basis": MetricBasis.INSUFFICIENT_FOR_NAQI.value,
            "overall_aqi": None,
            "exposure_band": None,
            "proxy_aqi": None,
            "proxy_exposure_band": None,
            "dominant_pollutant": None,
            "sub_indices": {},
            "eligible_pollutants": [],
            "who_pm25_ratio": who_pm25_ratio,
            "o3_avg_window": o3_avg_window,
        }

    # Modeled CAMS estimates never claim station-based official AQI.
    if data_source_type == DataSourceType.MODEL_ESTIMATE.value:
        dom_param = max(sub_indices, key=lambda p: sub_indices[p]["raw_uncapped_sub_index"])
        overall_aqi = sub_indices[dom_param]["sub_index"]
        overall_band = exposure_band_from_aqi(sub_indices[dom_param]["raw_uncapped_sub_index"])
        return {
            "status": "OK",
            "metric_basis": MetricBasis.CPCB_BREAKPOINT_MODEL_ESTIMATE.value,
            "overall_aqi": overall_aqi,
            "exposure_band": overall_band,
            "proxy_aqi": overall_aqi,
            "proxy_exposure_band": overall_band,
            "dominant_pollutant": dom_param,
            "sub_indices": sub_indices,
            "eligible_pollutants": sorted(sub_indices.keys()),
            "who_pm25_ratio": who_pm25_ratio,
            "o3_avg_window": o3_avg_window,
        }

    # LIVE ground monitor completeness gate:
    # >= 3 eligible pollutants (including pm25 or pm10), >= 16 hourly rows per 24h pollutant,
    # >= 6 hourly rows per 8h pollutant (or >= 1 row for O3 >= 209 ug/m3 1h rule).
    counts = observation_counts or {p: 1 for p in sub_indices}
    eligible: list[str] = []
    for param, entry in sub_indices.items():
        cnt = int(counts.get(param, 0))
        if param in POLLUTANTS_24H and cnt >= 16:
            eligible.append(param)
        elif param == "co" and cnt >= 6:
            eligible.append(param)
        elif param == "o3":
            if entry.get("o3_avg_window") == "1h" and cnt >= 1:
                eligible.append(param)
            elif cnt >= 6:
                eligible.append(param)

    has_particulate = ("pm25" in eligible) or ("pm10" in eligible)
    passes_gate = len(eligible) >= 3 and has_particulate

    if passes_gate:
        dom_param = max(eligible, key=lambda p: sub_indices[p]["raw_uncapped_sub_index"])
        overall_aqi = sub_indices[dom_param]["sub_index"]
        overall_band = exposure_band_from_aqi(sub_indices[dom_param]["raw_uncapped_sub_index"])
        return {
            "status": "OK",
            "metric_basis": MetricBasis.CPCB_NAQI_STATION_BASED.value,
            "overall_aqi": overall_aqi,
            "exposure_band": overall_band,
            "proxy_aqi": overall_aqi,
            "proxy_exposure_band": overall_band,
            "dominant_pollutant": dom_param,
            "sub_indices": sub_indices,
            "eligible_pollutants": sorted(eligible),
            "who_pm25_ratio": who_pm25_ratio,
            "o3_avg_window": o3_avg_window,
        }

    # Gate failed: emit INSUFFICIENT_FOR_NAQI + overall_aqi=None while retaining sub-indices & PM2.5 proxy
    proxy_aqi = sub_indices["pm25"]["sub_index"] if "pm25" in sub_indices else None
    proxy_band = sub_indices["pm25"]["band"] if "pm25" in sub_indices else None
    fallback_basis = (
        MetricBasis.HOURLY_PM25_PROXY.value if "pm25" in sub_indices else MetricBasis.INSUFFICIENT_FOR_NAQI.value
    )
    return {
        "status": "INSUFFICIENT_FOR_NAQI",
        "metric_basis": fallback_basis,
        "overall_aqi": None,
        "exposure_band": None,
        "proxy_aqi": proxy_aqi,
        "proxy_exposure_band": proxy_band,
        "dominant_pollutant": "pm25" if "pm25" in sub_indices else None,
        "sub_indices": sub_indices,
        "eligible_pollutants": sorted(eligible),
        "who_pm25_ratio": who_pm25_ratio,
        "o3_avg_window": o3_avg_window,
    }
