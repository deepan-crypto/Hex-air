"""Elder & Cricket rule-based verdicts, 2-hour cricket peak check, explicit modifier flags, and 24h window scan."""

from __future__ import annotations

from typing import Any

from shared.models import (
    CPCB_SATISFACTORY_PM25_CAP,
    ConfidenceTier,
    DataSourceType,
    EXPOSURE_BAND_ORDER,
    ExposureBand,
    ModifierFlag,
    Persona,
    Verdict,
)

_BAND_TO_VERDICT: dict[str, str] = {
    ExposureBand.GOOD.value: Verdict.LOWER_EXPOSURE_WINDOW.value,
    ExposureBand.SATISFACTORY.value: Verdict.SHORT_LOW_EXERTION.value,
    ExposureBand.MODERATE.value: Verdict.SHIFT_TIME_OR_GROUND.value,
    ExposureBand.POOR.value: Verdict.AVOID_OUTDOOR_STRESS.value,
    ExposureBand.VERY_POOR.value: Verdict.AVOID_OUTDOOR_STRESS.value,
    ExposureBand.SEVERE.value: Verdict.AVOID_OUTDOOR_STRESS.value,
}


def _worst_band(bands: list[str | None]) -> str | None:
    valid = [b for b in bands if b in EXPOSURE_BAND_ORDER]
    if not valid:
        return None
    return max(valid, key=lambda b: EXPOSURE_BAND_ORDER[b])


def evaluate_persona_verdict(
    ground: dict[str, Any],
    exposure_band: str | None,
    confidence_tier: str,
    persona: str = Persona.ELDER.value,
    weather: dict[str, Any] | None = None,
    pm25: float | None = None,
    trend_3h: float | None = None,
    hourly_window_bands: list[str | None] | None = None,
    data_source_type: str | None = None,
    is_stale_fallback: bool = False,
) -> dict[str, Any]:
    """
    Evaluate Elder (target hour) or Cricket (2-hour peak [t, t+1]) rule verdict with zero hidden weights.
    Never labels any condition as "safe" or gives medical advice.
    """
    persona_norm = persona.strip().lower()
    weather = weather or {}
    flags: list[str] = []

    if pm25 is not None and pm25 > CPCB_SATISFACTORY_PM25_CAP:
        flags.append(ModifierFlag.WHO_4X_GAP.value)

    visibility = weather.get("visibility")
    if visibility is not None and float(visibility) < 1000.0:
        flags.append(ModifierFlag.LOW_VISIBILITY_FOG.value)

    wind_speed = weather.get("wind_speed_10m")
    if wind_speed is not None and float(wind_speed) < 5.0:
        flags.append(ModifierFlag.LOW_WIND_STAGNATION.value)

    if trend_3h is not None and float(trend_3h) > 0.0:
        flags.append(ModifierFlag.RISING_3H_TREND.value)

    if persona_norm == Persona.ELDER.value:
        if not ground.get("seating", False) or not ground.get("flat_path", False):
            flags.append(ModifierFlag.NO_SEATING_OR_UNEVEN.value)
    elif persona_norm == Persona.CRICKET.value:
        if not ground.get("has_pitch", False) or not ground.get("lighting", False):
            flags.append(ModifierFlag.NO_PITCH_OR_LIGHTS.value)

    if is_stale_fallback:
        flags.append(ModifierFlag.STALE_STATION_FALLBACK.value)

    if data_source_type == DataSourceType.MODEL_ESTIMATE.value:
        flags.append(ModifierFlag.CAMS_MODEL_GRID_45KM.value)

    if confidence_tier == ConfidenceTier.INSUFFICIENT_DATA.value or exposure_band not in EXPOSURE_BAND_ORDER:
        return {
            "persona": persona_norm,
            "evaluated_band": None,
            "verdict": Verdict.INSUFFICIENT_DATA.value,
            "flags": flags,
            "advisory_note": "Insufficient or stale air-quality observations; cannot confirm outdoor exposure window.",
        }

    if persona_norm == Persona.CRICKET.value:
        window_bands = hourly_window_bands if hourly_window_bands else [exposure_band]
        evaluated_band = _worst_band(window_bands)
    else:
        evaluated_band = exposure_band

    if evaluated_band is None:
        return {
            "persona": persona_norm,
            "evaluated_band": None,
            "verdict": Verdict.INSUFFICIENT_DATA.value,
            "flags": flags,
            "advisory_note": "Insufficient or stale air-quality observations; cannot confirm outdoor exposure window.",
        }

    verdict = _BAND_TO_VERDICT[evaluated_band]

    if persona_norm == Persona.CRICKET.value and not ground.get("has_pitch", False):
        advisory_note = "No cricket pitch at this ground; use candidate ranking for pitch-equipped grounds."
    elif verdict == Verdict.LOWER_EXPOSURE_WINDOW.value:
        advisory_note = "Lower exposure window based on current band; not a guarantee of air safety."
    elif verdict == Verdict.SHORT_LOW_EXERTION.value:
        advisory_note = "Consider shorter, lower-exertion activity and monitor sensitive symptoms."
    elif verdict == Verdict.SHIFT_TIME_OR_GROUND.value:
        advisory_note = "Moderate exposure band: consider shifting to a cleaner ground or upcoming window."
    else:
        advisory_note = "Elevated exposure band: avoid prolonged outdoor exertion and review cleaner windows."

    return {
        "persona": persona_norm,
        "evaluated_band": evaluated_band,
        "verdict": verdict,
        "flags": flags,
        "advisory_note": advisory_note,
    }


def scan_24h_windows(
    hourly_series: list[dict[str, Any]],
    persona: str,
    ground: dict[str, Any],
) -> dict[str, Any]:
    """Scan up to 24 upcoming hourly slots and select the lowest-exposure upcoming window."""
    persona_norm = persona.strip().lower()
    slots_to_scan = hourly_series[:24]
    evaluated_slots: list[dict[str, Any]] = []

    for idx, slot in enumerate(slots_to_scan):
        band_t = slot.get("exposure_band")
        pm25_t = slot.get("pm25")
        if persona_norm == Persona.CRICKET.value and idx + 1 < len(slots_to_scan):
            next_slot = slots_to_scan[idx + 1]
            window_bands = [band_t, next_slot.get("exposure_band")]
            pm25_vals = [v for v in (pm25_t, next_slot.get("pm25")) if v is not None]
            effective_pm25 = max(pm25_vals) if pm25_vals else None
        else:
            window_bands = [band_t]
            effective_pm25 = pm25_t

        trend_3h = slot.get("trend_3h")
        if trend_3h is None and idx >= 3:
            prev_pm25 = slots_to_scan[idx - 3].get("pm25")
            if prev_pm25 is not None and pm25_t is not None:
                trend_3h = round(float(pm25_t) - float(prev_pm25), 2)

        res = evaluate_persona_verdict(
            ground=ground,
            exposure_band=band_t,
            confidence_tier=str(slot.get("confidence_tier", ConfidenceTier.LOW.value)),
            persona=persona_norm,
            weather={
                "visibility": slot.get("visibility"),
                "wind_speed_10m": slot.get("wind_speed_10m"),
            },
            pm25=effective_pm25,
            trend_3h=trend_3h,
            hourly_window_bands=window_bands,
            data_source_type=slot.get("data_source_type"),
            is_stale_fallback=bool(slot.get("is_stale_fallback", False)),
        )

        evaluated_slots.append(
            {
                "hour_ts": slot.get("hour_ts") or slot.get("event_ts"),
                "metric_basis": slot.get("metric_basis"),
                "exposure_band": res["evaluated_band"],
                "target_hour_band": band_t,
                "verdict": res["verdict"],
                "flags": res["flags"],
                "pm25": effective_pm25,
                "aqi": slot.get("aqi"),
                "data_source_type": slot.get("data_source_type"),
            }
        )

    valid_slots = [s for s in evaluated_slots if s["exposure_band"] in EXPOSURE_BAND_ORDER]
    best_window = None
    if valid_slots:
        best_window = min(
            valid_slots,
            key=lambda s: (
                EXPOSURE_BAND_ORDER[s["exposure_band"]],
                float(s["pm25"]) if s["pm25"] is not None else float("inf"),
                str(s["hour_ts"] or ""),
            ),
        )

    return {
        "ground_id": ground["ground_id"],
        "persona": persona_norm,
        "slots": evaluated_slots,
        "best_window": best_window,
    }
