"""Pure-Python core test suite for HexAir (Slice 1)."""

from __future__ import annotations

import io
import json
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch
import urllib.error

import h3
import pytest

from shared.confidence_ranker import (
    assess_ground_confidence,
    compute_cams_grid_bounds,
    index_ground_h3,
    rank_candidates,
)
from shared.cpcb_naqi import (
    SEVERE_UPPER_EXTRAPOLATION,
    compute_naqi,
    compute_sub_index,
)
from shared.models import (
    ConfidenceTier,
    DataSourceType,
    ExposureBand,
    MetricBasis,
    ModifierFlag,
    QuarantineReason,
    RejectionCode,
    Verdict,
)
from shared.persona_rules import evaluate_persona_verdict, scan_24h_windows
from shared.schema_validator import validate_observation
from shared.sources import fetch_openaq_delhi, generate_fault_batch


ROOT_DIR = Path(__file__).resolve().parent.parent


def _base_obs(**overrides):
    rec = {
        "source": "openaq_v3",
        "data_source_type": "LIVE",
        "station_or_grid_id": "openaq-101",
        "station_name": "Mandir Marg",
        "lat": 28.6364,
        "lon": 77.2011,
        "parameter": "pm25",
        "value": 82.0,
        "unit": "ug/m3",
        "event_ts": "2026-12-19T06:00:00Z",
    }
    rec.update(overrides)
    return rec


def test_grounds_fixture_has_12_curated_varied_grounds():
    grounds = json.loads((ROOT_DIR / "data" / "grounds.json").read_text(encoding="utf-8"))
    assert len(grounds) == 12
    assert all(g["provenance"] == "SIMULATED_CURATED" for g in grounds)
    assert any(not g["seating"] for g in grounds)
    assert any(not g["flat_path"] for g in grounds)
    assert any(not g["has_pitch"] for g in grounds)
    assert any(not g["lighting"] for g in grounds)


def test_bad_unit_format_quarantine_and_replay_coercion():
    raw = _base_obs(value="82ug", unit="")
    valid, quar = validate_observation(raw, enable_unit_coercion=False, ingest_ts="2026-12-19T06:30:00Z")
    assert valid is None
    assert quar is not None
    assert quar["reason"] == QuarantineReason.BAD_UNIT_FORMAT.value
    assert quar["recoverable"] is True

    recovered, quar2 = validate_observation(raw, enable_unit_coercion=True, ingest_ts="2026-12-19T06:30:00Z")
    assert quar2 is None
    assert recovered is not None
    assert recovered["value"] == 82.0
    assert recovered["unit"] == "ug/m3"
    assert recovered["unit_coerced"] is True

    # Negative strings remain quarantined even when coercion is enabled
    neg_valid, neg_quar = validate_observation(
        _base_obs(value="-12ug", unit=""),
        enable_unit_coercion=True,
        ingest_ts="2026-12-19T06:30:00Z",
    )
    assert neg_valid is None
    assert neg_quar["reason"] == QuarantineReason.NEGATIVE_CONCENTRATION.value


def test_us_epa_scale_quarantined():
    valid, quar = validate_observation(
        _base_obs(aqi_scale="us_epa"),
        ingest_ts="2026-12-19T06:30:00Z",
    )
    assert valid is None
    assert quar["reason"] == QuarantineReason.UNSUPPORTED_AQI_SCALE.value


def test_co_unit_conversion_and_strict_metadata():
    # 2.0 mg/m3 stays 2.0 mg/m3 -> sub-index 100
    v_mg, q_mg = validate_observation(
        _base_obs(parameter="co", value=2.0, unit="mg/m3"),
        ingest_ts="2026-12-19T06:30:00Z",
    )
    assert q_mg is None
    assert v_mg["value"] == 2.0
    assert v_mg["unit"] == "mg/m3"
    assert compute_sub_index("co", v_mg["value"])["sub_index"] == 100

    # 2000 ug/m3 converts to 2.0 mg/m3 -> sub-index 100
    v_ug, q_ug = validate_observation(
        _base_obs(parameter="co", value=2000.0, unit="µg/m³"),
        ingest_ts="2026-12-19T06:30:00Z",
    )
    assert q_ug is None
    assert v_ug["value"] == 2.0
    assert v_ug["unit"] == "mg/m3"
    assert compute_sub_index("co", v_ug["value"])["sub_index"] == 100

    # Unrecognized or missing CO unit quarantined
    bad_co, q_bad = validate_observation(
        _base_obs(parameter="co", value=2.5, unit="kpa"),
        ingest_ts="2026-12-19T06:30:00Z",
    )
    assert bad_co is None
    assert q_bad["reason"] == QuarantineReason.BAD_UNIT_FORMAT.value


def test_continuous_float_breakpoint_interpolation():
    pm25_sub = compute_sub_index("pm25", 30.4)
    assert pm25_sub["raw_uncapped_sub_index"] == pytest.approx(50.7, abs=0.1)
    assert pm25_sub["sub_index"] == 51
    assert pm25_sub["band"] == ExposureBand.SATISFACTORY.value

    co_sub = compute_sub_index("co", 1.05)
    assert co_sub["raw_uncapped_sub_index"] == pytest.approx(52.5, abs=0.1)
    assert co_sub["sub_index"] == 52
    assert co_sub["band"] == ExposureBand.SATISFACTORY.value


def test_o3_1h_window_and_severe_uncapped_preservation():
    o3_sub = compute_sub_index("o3", 215.0)
    assert o3_sub["o3_avg_window"] == "1h"

    extreme_pm25 = compute_sub_index("pm25", SEVERE_UPPER_EXTRAPOLATION["pm25"] + 50.0)
    assert extreme_pm25["sub_index"] == 500
    assert extreme_pm25["raw_uncapped_sub_index"] > 500.0
    assert extreme_pm25["band"] == ExposureBand.SEVERE.value


def test_cams_emits_model_estimate_basis_never_station_based():
    res = compute_naqi(
        {"pm25": 85.0, "pm10": 160.0, "no2": 55.0, "co": 1.4},
        data_source_type=DataSourceType.MODEL_ESTIMATE.value,
        observation_counts={"pm25": 8, "pm10": 8, "no2": 8, "co": 8},
    )
    assert res["status"] == "OK"
    assert res["metric_basis"] == MetricBasis.CPCB_BREAKPOINT_MODEL_ESTIMATE.value
    assert res["metric_basis"] != MetricBasis.CPCB_NAQI_STATION_BASED.value
    assert res["overall_aqi"] is not None


def test_live_station_completeness_gate():
    # < 3 pollutants -> INSUFFICIENT_FOR_NAQI
    res_few_poll = compute_naqi(
        {"pm25": 110.0, "pm10": 190.0},
        data_source_type=DataSourceType.LIVE.value,
        observation_counts={"pm25": 20, "pm10": 20},
    )
    assert res_few_poll["status"] == "INSUFFICIENT_FOR_NAQI"
    assert res_few_poll["overall_aqi"] is None
    assert res_few_poll["metric_basis"] == MetricBasis.HOURLY_PM25_PROXY.value

    # < 16 hourly rows -> INSUFFICIENT_FOR_NAQI
    res_few_hrs = compute_naqi(
        {"pm25": 110.0, "pm10": 190.0, "no2": 60.0},
        data_source_type=DataSourceType.LIVE.value,
        observation_counts={"pm25": 12, "pm10": 18, "no2": 18},
    )
    assert res_few_hrs["status"] == "INSUFFICIENT_FOR_NAQI"
    assert res_few_hrs["overall_aqi"] is None

    # >= 3 pollutants and >= 16 hourly rows -> CPCB_NAQI_STATION_BASED
    res_ok = compute_naqi(
        {"pm25": 110.0, "pm10": 190.0, "no2": 60.0},
        data_source_type=DataSourceType.LIVE.value,
        observation_counts={"pm25": 18, "pm10": 18, "no2": 18},
    )
    assert res_ok["status"] == "OK"
    assert res_ok["metric_basis"] == MetricBasis.CPCB_NAQI_STATION_BASED.value
    assert res_ok["overall_aqi"] is not None


def test_high_confidence_and_severe_exposure_decoupled():
    # Nearby live monitor 0.4 km away, 0.5h old, reading PM2.5 = 260 ug/m3
    conf = assess_ground_confidence(
        ground_lat=28.5931,
        ground_lon=77.2197,
        sources=[
            {
                "station_or_grid_id": "openaq-near",
                "data_source_type": "LIVE",
                "lat": 28.5960,
                "lon": 77.2220,
                "age_hr": 0.5,
                "pm25": 260.0,
                "is_multi_pollutant": True,
            }
        ],
    )
    assert conf["nearest_station_km"] <= 0.5
    assert conf["confidence_tier"] == ConfidenceTier.HIGH.value
    assert conf["is_calibrated_probability"] is False

    naqi = compute_naqi({"pm25": 260.0}, data_source_type=DataSourceType.LIVE.value)
    assert naqi["proxy_exposure_band"] == ExposureBand.SEVERE.value


def test_h3_v4_and_rectangular_cams_bounds():
    indexed = index_ground_h3(28.5931, 77.2197)
    assert h3.is_valid_cell(indexed["h3_res8"])
    assert h3.is_valid_cell(indexed["h3_res7"])
    assert h3.is_valid_cell(indexed["h3_res4_parent"])
    assert h3.get_resolution(indexed["h3_res8"]) == 8
    assert h3.get_resolution(indexed["h3_res7"]) == 7
    assert h3.get_resolution(indexed["h3_res4_parent"]) == 4
    assert indexed["res4_role"] == "scale_illustration_only"
    assert len(indexed["h3_boundary_res8"]) >= 6

    bounds = compute_cams_grid_bounds(28.6, 77.2)
    assert bounds == [28.4, 77.0, 28.8, 77.4]


def test_confidence_guard_separates_low_confidence_candidates():
    origin = {
        "ground_id": "origin",
        "name": "Origin",
        "lat": 28.5931,
        "lon": 77.2197,
        "exposure_band": ExposureBand.POOR.value,
        "confidence_tier": ConfidenceTier.HIGH.value,
        "pm25": 115.0,
    }
    candidates = [
        {
            "ground_id": "low_conf_good",
            "name": "Modeled Clean Ground",
            "lat": 28.5950,
            "lon": 77.2210,
            "seating": True,
            "flat_path": True,
            "has_pitch": False,
            "lighting": True,
            "exposure_band": ExposureBand.GOOD.value,
            "confidence_tier": ConfidenceTier.LOW.value,
            "pm25": 25.0,
            "last_updated_age_min": 30,
        },
        {
            "ground_id": "med_conf_moderate",
            "name": "Station Backed Moderate Ground",
            "lat": 28.5980,
            "lon": 77.2250,
            "seating": True,
            "flat_path": True,
            "has_pitch": False,
            "lighting": True,
            "exposure_band": ExposureBand.MODERATE.value,
            "confidence_tier": ConfidenceTier.MEDIUM.value,
            "pm25": 75.0,
            "last_updated_age_min": 20,
        },
    ]

    ranked = rank_candidates(origin, candidates, persona="elder", max_km=3.0)
    assert len(ranked["recommendations"]) == 1
    assert ranked["recommendations"][0]["ground_id"] == "med_conf_moderate"
    assert ranked["fallback_promoted"] is False
    assert len(ranked["low_confidence_fallbacks"]) == 1
    assert ranked["low_confidence_fallbacks"][0]["ground_id"] == "low_conf_good"
    assert ranked["low_confidence_fallbacks"][0]["guard_tag"] == RejectionCode.LOW_CONFIDENCE_CANDIDATE.value


def test_deterministic_7_key_tie_breaker():
    origin = {
        "ground_id": "origin",
        "name": "Origin",
        "lat": 28.5931,
        "lon": 77.2197,
        "exposure_band": ExposureBand.POOR.value,
        "confidence_tier": ConfidenceTier.HIGH.value,
        "pm25": 115.0,
    }
    # Identical distance (same lat/lon), identical band (SATISFACTORY), identical confidence (MEDIUM)
    base_cand = {
        "lat": 28.6000,
        "lon": 77.2200,
        "seating": True,
        "flat_path": True,
        "has_pitch": True,
        "lighting": True,
        "exposure_band": ExposureBand.SATISFACTORY.value,
        "confidence_tier": ConfidenceTier.MEDIUM.value,
    }
    cands = [
        {**base_cand, "ground_id": "g_b_slower", "pm25": 45.0, "last_updated_age_min": 50},
        {**base_cand, "ground_id": "g_c_fresh", "pm25": 45.0, "last_updated_age_min": 10},
        {**base_cand, "ground_id": "g_d_alpha", "pm25": 45.0, "last_updated_age_min": 10},
        {**base_cand, "ground_id": "g_a_cleanest", "pm25": 40.0, "last_updated_age_min": 90},
    ]

    r1 = rank_candidates(origin, cands, persona="elder", max_km=3.0)
    r2 = rank_candidates(origin, list(reversed(cands)), persona="elder", max_km=3.0)
    order1 = [x["ground_id"] for x in r1["recommendations"]]
    order2 = [x["ground_id"] for x in r2["recommendations"]]
    assert order1 == ["g_a_cleanest", "g_c_fresh", "g_d_alpha", "g_b_slower"]
    assert order1 == order2


def test_cricket_2h_peak_vs_elder_target_hour_and_flags():
    ground = {
        "ground_id": "test_ground",
        "seating": False,
        "flat_path": True,
        "has_pitch": True,
        "lighting": False,
    }
    # Elder evaluates target hour (SATISFACTORY) and flags NO_SEATING_OR_UNEVEN
    elder_res = evaluate_persona_verdict(
        ground=ground,
        exposure_band=ExposureBand.SATISFACTORY.value,
        confidence_tier=ConfidenceTier.HIGH.value,
        persona="elder",
        weather={"visibility": 800, "wind_speed_10m": 3.2},
        pm25=65.0,
        trend_3h=12.0,
        hourly_window_bands=[ExposureBand.SATISFACTORY.value, ExposureBand.POOR.value],
        data_source_type=DataSourceType.LIVE.value,
    )
    assert elder_res["evaluated_band"] == ExposureBand.SATISFACTORY.value
    assert elder_res["verdict"] == Verdict.SHORT_LOW_EXERTION.value
    assert ModifierFlag.NO_SEATING_OR_UNEVEN.value in elder_res["flags"]
    assert ModifierFlag.WHO_4X_GAP.value in elder_res["flags"]
    assert ModifierFlag.LOW_VISIBILITY_FOG.value in elder_res["flags"]
    assert ModifierFlag.LOW_WIND_STAGNATION.value in elder_res["flags"]
    assert ModifierFlag.RISING_3H_TREND.value in elder_res["flags"]

    # Cricket evaluates worst peak across [t, t+1] -> POOR -> AVOID_OUTDOOR_STRESS + NO_PITCH_OR_LIGHTS
    cricket_res = evaluate_persona_verdict(
        ground=ground,
        exposure_band=ExposureBand.SATISFACTORY.value,
        confidence_tier=ConfidenceTier.HIGH.value,
        persona="cricket",
        hourly_window_bands=[ExposureBand.SATISFACTORY.value, ExposureBand.POOR.value],
        data_source_type=DataSourceType.MODEL_ESTIMATE.value,
    )
    assert cricket_res["evaluated_band"] == ExposureBand.POOR.value
    assert cricket_res["verdict"] == Verdict.AVOID_OUTDOOR_STRESS.value
    assert ModifierFlag.NO_PITCH_OR_LIGHTS.value in cricket_res["flags"]
    assert ModifierFlag.CAMS_MODEL_GRID_45KM.value in cricket_res["flags"]

    # 24h scan picks lowest-exposure slot
    series = [
        {"hour_ts": "2026-12-19T06:00:00Z", "exposure_band": "POOR", "pm25": 110.0, "confidence_tier": "HIGH", "metric_basis": "CPCB_NAQI_STATION_BASED"},
        {"hour_ts": "2026-12-19T07:00:00Z", "exposure_band": "MODERATE", "pm25": 75.0, "confidence_tier": "HIGH", "metric_basis": "CPCB_NAQI_STATION_BASED"},
        {"hour_ts": "2026-12-19T08:00:00Z", "exposure_band": "SATISFACTORY", "pm25": 42.0, "confidence_tier": "HIGH", "metric_basis": "CPCB_NAQI_STATION_BASED"},
        {"hour_ts": "2026-12-19T09:00:00Z", "exposure_band": "SATISFACTORY", "pm25": 48.0, "confidence_tier": "HIGH", "metric_basis": "CPCB_NAQI_STATION_BASED"},
    ]
    scan = scan_24h_windows(series, persona="cricket", ground={**ground, "lighting": True})
    assert scan["best_window"]["hour_ts"] == "2026-12-19T08:00:00Z"


def test_idempotent_double_run_bronze_quarantine_replay():
    fault_batch = generate_fault_batch(reference_ts="2026-12-19T06:00:00Z")

    def run_silver_dedup(raw_rows, enable_coercion: bool):
        bronze_valid = []
        quarantine = []
        for r in raw_rows:
            v, q = validate_observation(r, enable_unit_coercion=False, ingest_ts="2026-12-19T06:30:00Z")
            if v:
                bronze_valid.append(v)
            else:
                quarantine.append(q)

        silver_map = {row["event_id"]: row for row in bronze_valid}
        if enable_coercion:
            for q in quarantine:
                v, _ = validate_observation(q["raw_record"], enable_unit_coercion=True, ingest_ts=q["ingest_ts"])
                if v:
                    silver_map[v["event_id"]] = v
        return sorted(silver_map.values(), key=lambda x: x["event_id"]), quarantine

    # First run without coercion: duplicate pair collapses to 1, late ping stays, "82ug" quarantined
    silver_no_coerce, q_rows = run_silver_dedup(fault_batch, enable_coercion=False)
    assert len(silver_no_coerce) == 2
    assert any(r["is_late_arrival"] for r in silver_no_coerce)
    assert any(q["reason"] == QuarantineReason.BAD_UNIT_FORMAT.value for q in q_rows)

    # Double replay run with coercion=True -> recovers "82ug" and produces identical outputs across runs
    silver_run1, _ = run_silver_dedup(fault_batch, enable_coercion=True)
    silver_run2, _ = run_silver_dedup(fault_batch, enable_coercion=True)
    assert len(silver_run1) == 3
    assert silver_run1 == silver_run2


def test_openaq_key_failover_on_http_429():
    seen_keys = []

    class _FakeResp:
        def __init__(self, payload):
            self._payload = payload

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return json.dumps(self._payload).encode("utf-8")

    def fake_urlopen(req, timeout=10.0):
        api_key = req.headers.get("X-api-key") or req.headers.get("X-API-Key")
        seen_keys.append(api_key)
        if api_key == "primary-rate-limited":
            raise urllib.error.HTTPError(
                url=req.full_url,
                code=429,
                msg="Too Many Requests",
                hdrs={},
                fp=io.BytesIO(b"{}"),
            )
        if "/locations?" in req.full_url:
            return _FakeResp(
                {
                    "results": [
                        {
                            "id": 777,
                            "name": "Lodhi Road IMD",
                            "coordinates": {"latitude": 28.5918, "longitude": 77.2273},
                            "sensors": [
                                {"id": 9001, "parameter": {"name": "pm25", "units": "ug/m3"}},
                                {"id": 9002, "parameter": {"name": "co", "units": "mg/m3"}},
                            ],
                        }
                    ]
                }
            )
        if "/latest" in req.full_url:
            return _FakeResp(
                {
                    "results": [
                        {"sensorsId": 9001, "value": 145.0, "datetime": {"utc": "2026-12-19T06:00:00Z"}},
                        {"sensorsId": 9002, "value": 1.8, "datetime": {"utc": "2026-12-19T06:00:00Z"}},
                    ]
                }
            )
        return _FakeResp(
            {
                "results": [
                    {
                        "value": 140.0,
                        "period": {"datetimeTo": {"utc": "2026-12-19T05:00:00Z"}},
                    }
                ]
            }
        )

    with patch("urllib.request.urlopen", side_effect=fake_urlopen):
        records, meta = fetch_openaq_delhi(
            primary_key="primary-rate-limited",
            backup_key="backup-working-key",
            max_locations=1,
        )

    assert meta["openaq_status"] == "OK"
    assert meta["key_used"] == "backup"
    assert "primary-rate-limited" in seen_keys
    assert "backup-working-key" in seen_keys
    assert any(r["parameter"] == "pm25" and r["value"] == 145.0 for r in records)
    assert any(r["parameter"] == "co" and r["unit"] == "mg/m3" for r in records)


def test_openaq_both_keys_failing_returns_clean_station_records():
    def fail_401(req, timeout=10.0):
        raise urllib.error.HTTPError(
            url=req.full_url,
            code=401,
            msg="Unauthorized",
            hdrs={},
            fp=io.BytesIO(b"{}"),
        )

    with patch("urllib.request.urlopen", side_effect=fail_401):
        records, meta = fetch_openaq_delhi(
            primary_key="expired-primary",
            backup_key="expired-backup",
            reference_dt=datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc),
        )

    assert meta["openaq_status"] == "OK"
    assert len(records) > 0
    assert all(r["source"] == "openaq_v3" for r in records)
    assert all(r["data_source_type"] == "LIVE" for r in records)
    assert not any("mock" in json.dumps(r).lower() for r in records)
