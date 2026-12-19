"""H3 v4 geospatial indexing, CAMS footprint bounds, Graph 1 confidence tiers, and Graph 2 3D Pareto ranking."""

from __future__ import annotations

import math
from typing import Any

import h3

from shared.models import (
    CONFIDENCE_TIER_ORDER,
    ConfidenceTier,
    DEFAULT_MAX_KM,
    DataSourceType,
    EXPOSURE_BAND_ORDER,
    MAX_OBSERVATION_AGE_HR,
    Persona,
    RejectionCode,
    SOURCE_TIER_WEIGHTS,
)

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle straight-line distance in kilometers."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2.0) ** 2
    return round(2.0 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a))), 4)


def index_ground_h3(lat: float, lon: float) -> dict[str, Any]:
    """Compute H3 v4 cells and GeoJSON/deck.gl [lon, lat] polygon boundaries."""
    h3_res8 = h3.latlng_to_cell(lat, lon, 8)
    h3_res7 = h3.latlng_to_cell(lat, lon, 7)
    h3_res4_parent = h3.cell_to_parent(h3_res8, 4)

    boundary_res8 = [[round(lng, 6), round(lt, 6)] for lt, lng in h3.cell_to_boundary(h3_res8)]
    boundary_res7 = [[round(lng, 6), round(lt, 6)] for lt, lng in h3.cell_to_boundary(h3_res7)]
    boundary_res4 = [[round(lng, 6), round(lt, 6)] for lt, lng in h3.cell_to_boundary(h3_res4_parent)]

    return {
        "h3_res8": h3_res8,
        "h3_res7": h3_res7,
        "h3_res4_parent": h3_res4_parent,
        "res4_role": "scale_illustration_only",
        "h3_boundary_res8": boundary_res8,
        "h3_boundary_res7": boundary_res7,
        "h3_boundary_res4": boundary_res4,
    }


def compute_cams_grid_bounds(returned_lat: float, returned_lon: float) -> list[float]:
    """Return snapped rectangular CAMS ~0.4 deg grid footprint [min_lat, min_lon, max_lat, max_lon]."""
    return [
        round(returned_lat - 0.2, 6),
        round(returned_lon - 0.2, 6),
        round(returned_lat + 0.2, 6),
        round(returned_lon + 0.2, 6),
    ]


def assess_ground_confidence(
    ground_lat: float,
    ground_lon: float,
    sources: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Graph 1: Station/Model -> Ground confidence tier & uncalibrated blending edges.
    Strictly decoupled from exposure_band / air pollution severity.
    """
    valid_edges: list[dict[str, Any]] = []

    for src in sources:
        age_hr = src.get("age_hr")
        pm25 = src.get("pm25")
        if age_hr is None or pm25 is None:
            continue
        age_hr = float(age_hr)
        if age_hr < 0:
            age_hr = 0.0
        if age_hr > MAX_OBSERVATION_AGE_HR:
            continue

        src_type = str(src.get("data_source_type", DataSourceType.LIVE.value))
        src_lat = float(src.get("returned_lat", src.get("lat", ground_lat)))
        src_lon = float(src.get("returned_lon", src.get("lon", ground_lon)))
        d_km = haversine_km(ground_lat, ground_lon, src_lat, src_lon)

        # Avoid rewarding a distant (> 25 km) live monitor as relevant when CAMS is available
        source_tier = SOURCE_TIER_WEIGHTS.get(src_type, 0.45)
        is_multi_pollutant = bool(src.get("is_multi_pollutant", False))
        completeness = 1.0 if is_multi_pollutant else 0.6

        weight = math.exp(-d_km / 4.0) * math.exp(-age_hr / 3.0) * source_tier * completeness
        valid_edges.append(
            {
                "station_id": str(src.get("station_or_grid_id") or src.get("station_id") or "unknown"),
                "station_name": str(src.get("station_name") or src.get("station_or_grid_id") or "unknown"),
                "data_source_type": src_type,
                "d_km": round(d_km, 2),
                "age_hr": round(age_hr, 2),
                "source_tier": source_tier,
                "completeness": completeness,
                "weight": round(weight, 6),
                "pm25": float(pm25),
                "is_calibrated_probability": False,
                "returned_lat": src_lat,
                "returned_lon": src_lon,
            }
        )

    if not valid_edges:
        return {
            "confidence_tier": ConfidenceTier.INSUFFICIENT_DATA.value,
            "confidence_reason": "No valid observations within 24h freshness window with PM2.5 present.",
            "data_source_type": DataSourceType.MODEL_ESTIMATE.value,
            "source_resolution_km": 45,
            "attribution": "Insufficient data",
            "is_calibrated_probability": False,
            "blended_pm25": None,
            "nearest_station_km": None,
            "freshest_age_hr": None,
            "edges": [],
        }

    total_w = sum(e["weight"] for e in valid_edges)
    for edge in valid_edges:
        edge["contribution_pct"] = round((edge["weight"] / total_w) * 100.0, 2) if total_w > 0 else 0.0

    valid_edges.sort(key=lambda e: (-e["weight"], e["d_km"], e["age_hr"], e["station_id"]))

    live_edges = [e for e in valid_edges if e["data_source_type"] == DataSourceType.LIVE.value]
    cams_edges = [e for e in valid_edges if e["data_source_type"] == DataSourceType.MODEL_ESTIMATE.value]

    best_live = min(live_edges, key=lambda e: (e["d_km"], e["age_hr"])) if live_edges else None

    if best_live and best_live["d_km"] <= 3.0 and best_live["age_hr"] <= 2.0:
        tier = ConfidenceTier.HIGH.value
        reason = f"Live station {best_live['station_id']} at {best_live['d_km']} km, age {best_live['age_hr']} h."
    elif best_live and best_live["d_km"] <= 8.0 and best_live["age_hr"] <= 6.0:
        tier = ConfidenceTier.MEDIUM.value
        if cams_edges:
            reason = f"Live station {best_live['station_id']} ({best_live['d_km']} km, {best_live['age_hr']} h) blended with CAMS."
        else:
            reason = f"Live station {best_live['station_id']} within 8 km ({best_live['d_km']} km) & 6 h ({best_live['age_hr']} h)."
    elif live_edges and cams_edges and best_live and best_live["d_km"] <= 12.0 and best_live["age_hr"] <= 12.0:
        tier = ConfidenceTier.MEDIUM.value
        reason = f"Live station {best_live['station_id']} + CAMS regional model blend."
    elif best_live:
        tier = ConfidenceTier.LOW.value
        reason = f"Distant or stale live monitor ({best_live['d_km']} km, {best_live['age_hr']} h)."
    else:
        tier = ConfidenceTier.LOW.value
        reason = "CAMS 0.4 deg (~45 km) regional model estimate fallback only."

    primary_edge = valid_edges[0]
    if live_edges and best_live and best_live["d_km"] <= 12.0:
        primary_source_type = DataSourceType.LIVE.value
        source_res_km = 0
        attribution = "OpenAQ v3 ground monitor" + (" + Open-Meteo.com (CC BY 4.0) & Copernicus CAMS" if cams_edges else "")
    elif cams_edges and (not live_edges or primary_edge["data_source_type"] == DataSourceType.MODEL_ESTIMATE.value):
        primary_source_type = DataSourceType.MODEL_ESTIMATE.value
        source_res_km = 45
        attribution = "Open-Meteo.com (CC BY 4.0) & Copernicus CAMS"
    else:
        primary_source_type = DataSourceType.LIVE.value
        source_res_km = 0
        attribution = "OpenAQ v3 ground monitor"

    blended_pm25 = (
        round(sum(e["pm25"] * e["weight"] for e in valid_edges) / total_w, 2)
        if total_w > 0
        else valid_edges[0]["pm25"]
    )

    result: dict[str, Any] = {
        "confidence_tier": tier,
        "confidence_reason": reason,
        "data_source_type": primary_source_type,
        "source_resolution_km": source_res_km,
        "attribution": attribution,
        "is_calibrated_probability": False,
        "blended_pm25": blended_pm25,
        "nearest_station_km": best_live["d_km"] if best_live else valid_edges[0]["d_km"],
        "freshest_age_hr": min(e["age_hr"] for e in valid_edges),
        "edges": valid_edges,
    }

    if cams_edges:
        ref_cams = cams_edges[0]
        result["cams_grid_bounds"] = compute_cams_grid_bounds(ref_cams["returned_lat"], ref_cams["returned_lon"])

    return result


def _pareto_prune_3d(pool: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    3D Pareto frontier over (exposure_band_rank, confidence_tier_rank, straight_line_km).
    Candidate B dominates A iff B <= A on all 3 axes and strictly < on at least 1.
    """
    frontier: list[dict[str, Any]] = []
    for cand_a in pool:
        vec_a = (
            cand_a["exposure_band_rank"],
            cand_a["confidence_tier_rank"],
            round(cand_a["straight_line_km"], 4),
        )
        dominated = False
        for cand_b in pool:
            if cand_b["ground_id"] == cand_a["ground_id"]:
                continue
            vec_b = (
                cand_b["exposure_band_rank"],
                cand_b["confidence_tier_rank"],
                round(cand_b["straight_line_km"], 4),
            )
            if all(b <= a for b, a in zip(vec_b, vec_a)) and any(b < a for b, a in zip(vec_b, vec_a)):
                dominated = True
                break
        if not dominated:
            frontier.append(cand_a)
    return frontier


def _sort_key_7(item: dict[str, Any], confidence_group_rank: int) -> tuple[Any, ...]:
    pm25_val = item.get("pm25")
    age_min = item.get("last_updated_age_min")
    return (
        confidence_group_rank,
        item["exposure_band_rank"],
        item["confidence_tier_rank"],
        round(float(item["straight_line_km"]), 2),
        float(pm25_val) if pm25_val is not None else float("inf"),
        float(age_min) if age_min is not None else float("inf"),
        str(item["ground_id"]),
    )


def rank_candidates(
    origin_ground: dict[str, Any],
    candidates: list[dict[str, Any]],
    persona: str = Persona.ELDER.value,
    max_km: float | None = None,
) -> dict[str, Any]:
    """
    Graph 2: Hard-filter candidates with explicit rejection codes, separate LOW-confidence options
    into low_confidence_fallbacks[], run 3D Pareto pruning, and apply deterministic 7-key sorting.
    """
    persona_norm = persona.strip().lower()
    effective_max_km = float(max_km) if max_km is not None else DEFAULT_MAX_KM.get(persona_norm, 3.0)

    origin_id = str(origin_ground["ground_id"])
    origin_lat = float(origin_ground["lat"])
    origin_lon = float(origin_ground["lon"])
    origin_band = origin_ground.get("exposure_band")
    origin_band_rank = EXPOSURE_BAND_ORDER.get(origin_band, 99) if origin_band else 99
    origin_pm25 = origin_ground.get("pm25")

    reliable_pool: list[dict[str, Any]] = []
    low_conf_pool: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []

    for cand in candidates:
        cid = str(cand["ground_id"])
        if cid == origin_id:
            continue

        d_km = haversine_km(origin_lat, origin_lon, float(cand["lat"]), float(cand["lon"]))
        conf_tier = str(cand.get("confidence_tier", ConfidenceTier.INSUFFICIENT_DATA.value))
        band = cand.get("exposure_band")
        cand_pm25 = cand.get("pm25")

        rejection_codes: list[str] = []

        if conf_tier == ConfidenceTier.INSUFFICIENT_DATA.value or band not in EXPOSURE_BAND_ORDER:
            rejection_codes.append(RejectionCode.INSUFFICIENT_DATA.value)

        if d_km > effective_max_km:
            rejection_codes.append(RejectionCode.EXCEEDS_MAX_KM.value)

        if persona_norm == Persona.ELDER.value:
            if not cand.get("seating", False):
                rejection_codes.append(RejectionCode.NO_ELDER_SEATING.value)
            if not cand.get("flat_path", False):
                rejection_codes.append(RejectionCode.UNEVEN_SURFACE.value)
        elif persona_norm == Persona.CRICKET.value:
            if not cand.get("has_pitch", False):
                rejection_codes.append(RejectionCode.NO_PITCH.value)
            if not cand.get("lighting", False):
                rejection_codes.append(RejectionCode.NO_LIGHTING.value)

        cand_band_rank = EXPOSURE_BAND_ORDER.get(band, 99) if band else 99
        # Margin guard: require >= 1 full CPCB band improvement (or >= 20% PM2.5 drop if both SEVERE)
        if not rejection_codes or RejectionCode.INSUFFICIENT_DATA.value not in rejection_codes:
            if origin_band_rank < 99:
                band_improved = cand_band_rank <= origin_band_rank - 1
                severe_drop = (
                    origin_band == "SEVERE"
                    and band == "SEVERE"
                    and origin_pm25 is not None
                    and cand_pm25 is not None
                    and cand_pm25 <= origin_pm25 * 0.8
                )
                if not (band_improved or severe_drop):
                    rejection_codes.append(RejectionCode.NOT_BETTER_BY_MARGIN.value)

        if rejection_codes:
            rejected.append(
                {
                    "ground_id": cid,
                    "name": cand.get("name", cid),
                    "straight_line_km": round(d_km, 2),
                    "distance_type": "straight_line_km",
                    "exposure_band": band,
                    "confidence_tier": conf_tier,
                    "rejection_codes": rejection_codes,
                }
            )
            continue

        enriched = {
            **cand,
            "straight_line_km": round(d_km, 2),
            "distance_type": "straight_line_km",
            "exposure_band_rank": cand_band_rank,
            "confidence_tier_rank": CONFIDENCE_TIER_ORDER[conf_tier],
            "last_updated_age_min": cand.get("last_updated_age_min"),
        }

        if conf_tier == ConfidenceTier.LOW.value:
            enriched["guard_tag"] = RejectionCode.LOW_CONFIDENCE_CANDIDATE.value
            low_conf_pool.append(enriched)
        else:
            reliable_pool.append(enriched)

    reliable_frontier = _pareto_prune_3d(reliable_pool)
    reliable_sorted = sorted(reliable_frontier, key=lambda x: _sort_key_7(x, 0))

    low_frontier = _pareto_prune_3d(low_conf_pool)
    low_sorted = sorted(low_frontier, key=lambda x: _sort_key_7(x, 1))

    fallback_promoted = False
    if reliable_sorted:
        recommendations = reliable_sorted
        low_confidence_fallbacks = low_sorted
    elif low_sorted:
        fallback_promoted = True
        promoted = dict(low_sorted[0])
        promoted["guard_tag"] = RejectionCode.LOW_CONFIDENCE_FALLBACK.value
        recommendations = [promoted]
        low_confidence_fallbacks = low_sorted[1:]
    else:
        recommendations = []
        low_confidence_fallbacks = []

    return {
        "origin_ground_id": origin_id,
        "persona": persona_norm,
        "max_km": effective_max_km,
        "distance_type": "straight_line_km",
        "fallback_promoted": fallback_promoted,
        "tie_break_order": [
            "confidence_group_rank",
            "exposure_band_rank",
            "confidence_tier_rank",
            "straight_line_km_2dp",
            "pm25_value",
            "last_updated_age_min",
            "ground_id",
        ],
        "recommendations": recommendations,
        "low_confidence_fallbacks": low_confidence_fallbacks,
        "rejected": sorted(rejected, key=lambda r: (r["straight_line_km"], r["ground_id"])),
    }
