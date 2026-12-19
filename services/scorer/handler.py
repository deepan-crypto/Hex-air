"""Scorer Lambda (Step Functions Step 2): reads Silver Parquet, runs Graph 1/2 + persona rules, writes Gold Parquet & snapshot."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import awswrangler as wr
import boto3
import pandas as pd

from shared.confidence_ranker import (
    assess_ground_confidence,
    compute_cams_grid_bounds,
    haversine_km,
    index_ground_h3,
    rank_candidates,
)
from shared.cpcb_naqi import compute_naqi
from shared.models import ConfidenceTier, DataSourceType, DEFAULT_MAX_KM, ExposureBand, MetricBasis, Persona
from shared.persona_rules import evaluate_persona_verdict, scan_24h_windows
from shared.schema_validator import format_utc_iso, parse_utc_timestamp

s3 = boto3.client("s3")
sqs = boto3.client("sqs")
dynamodb = boto3.resource("dynamodb")


def _load_grounds() -> list[dict[str, Any]]:
    candidates = [
        Path("/opt/python/data/grounds.json"),
        Path(__file__).resolve().parent.parent.parent / "data" / "grounds.json",
    ]
    for p in candidates:
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    raise FileNotFoundError("data/grounds.json not found in layer or repo path")


def _delete_prefix(bucket: str, prefix: str) -> None:
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        objs = [{"Key": o["Key"]} for o in (page.get("Contents") or [])]
        if objs:
            s3.delete_objects(Bucket=bucket, Delete={"Objects": objs})


def _get_dlq_count(dlq_url: str) -> int:
    if not dlq_url:
        return 0
    try:
        attrs = sqs.get_queue_attributes(QueueUrl=dlq_url, AttributeNames=["ApproximateNumberOfMessages"]).get("Attributes") or {}
        return int(attrs.get("ApproximateNumberOfMessages", 0))
    except Exception:
        return 0


def _read_silver_df(bucket: str) -> pd.DataFrame:
    silver_path = f"s3://{bucket}/silver/observations/"
    try:
        return wr.s3.read_parquet(path=silver_path, dataset=True)
    except Exception:
        return pd.DataFrame()


def _build_sources_for_ground(
    ground: dict[str, Any],
    silver_records: list[dict[str, Any]],
    now_dt: datetime,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """
    Build Graph 1 candidate sources, station 24h series, and CAMS hourly series near a ground.
    """
    g_lat, g_lon = float(ground["lat"]), float(ground["lon"])

    # Group LIVE records by station_id
    live_by_station: dict[str, list[dict[str, Any]]] = {}
    cams_by_grid_ts: dict[str, dict[str, dict[str, Any]]] = {}

    for rec in silver_records:
        src_type = rec.get("data_source_type")
        sid = str(rec.get("station_or_grid_id"))
        if src_type == DataSourceType.LIVE.value:
            live_by_station.setdefault(sid, []).append(rec)
        elif src_type == DataSourceType.MODEL_ESTIMATE.value:
            cams_by_grid_ts.setdefault(sid, {}).setdefault(str(rec["event_ts"]), {"meta": rec, "pollutants": {}})
            cams_by_grid_ts[sid][str(rec["event_ts"])]["pollutants"][str(rec["parameter"])] = float(rec["value"])

    graph_sources: list[dict[str, Any]] = []
    station_naqi_map: dict[str, dict[str, Any]] = {}

    for sid, rows in live_by_station.items():
        # Past/current readings only (not future)
        parsed_rows: list[tuple[datetime, dict[str, Any]]] = []
        for r in rows:
            dt = parse_utc_timestamp(str(r["event_ts"]))
            if dt is not None:
                parsed_rows.append((dt, r))
        if not parsed_rows:
            continue
        parsed_rows.sort(key=lambda x: x[0])

        latest_dt, latest_row = parsed_rows[-1]
        age_hr = max(0.0, (now_dt - latest_dt).total_seconds() / 3600.0)

        # Aggregate latest pollutant values & 24h hourly observation counts
        poll_vals: dict[str, float] = {}
        poll_hours: dict[str, set[str]] = {}
        for dt, r in parsed_rows:
            if (latest_dt - dt).total_seconds() <= 24 * 3600:
                p = str(r["parameter"])
                poll_vals[p] = float(r["value"])
                poll_hours.setdefault(p, set()).add(dt.strftime("%Y-%m-%dT%H"))

        if "pm25" not in poll_vals:
            continue

        obs_counts = {p: len(hrs) for p, hrs in poll_hours.items()}
        naqi = compute_naqi(poll_vals, data_source_type=DataSourceType.LIVE.value, observation_counts=obs_counts)
        is_multi = naqi["status"] == "OK"

        graph_sources.append(
            {
                "station_or_grid_id": sid,
                "station_name": latest_row.get("station_name", sid),
                "data_source_type": DataSourceType.LIVE.value,
                "lat": float(latest_row["lat"]),
                "lon": float(latest_row["lon"]),
                "age_hr": age_hr,
                "pm25": poll_vals["pm25"],
                "is_multi_pollutant": is_multi,
            }
        )
        station_naqi_map[sid] = {
            "naqi": naqi,
            "age_hr": age_hr,
            "poll_vals": poll_vals,
            "latest_dt": latest_dt,
            "station_name": latest_row.get("station_name", sid),
        }

    # Select nearest CAMS grid cell for this ground
    cams_hourly_slots: list[dict[str, Any]] = []
    if cams_by_grid_ts:
        best_grid_id = min(
            cams_by_grid_ts.keys(),
            key=lambda gid: haversine_km(
                g_lat,
                g_lon,
                float(next(iter(cams_by_grid_ts[gid].values()))["meta"]["returned_lat"]),
                float(next(iter(cams_by_grid_ts[gid].values()))["meta"]["returned_lon"]),
            ),
        )
        grid_slots = cams_by_grid_ts[best_grid_id]
        sorted_ts = sorted(grid_slots.keys())
        # Find slot closest to now_dt for current CAMS source
        closest_ts = min(
            sorted_ts,
            key=lambda ts: abs((parse_utc_timestamp(ts) - now_dt).total_seconds()) if parse_utc_timestamp(ts) else 1e9,
        )
        closest_entry = grid_slots[closest_ts]
        closest_meta = closest_entry["meta"]
        closest_polls = closest_entry["pollutants"]
        if "pm25" in closest_polls:
            closest_dt = parse_utc_timestamp(closest_ts) or now_dt
            cams_age = max(0.0, (now_dt - closest_dt).total_seconds() / 3600.0)
            graph_sources.append(
                {
                    "station_or_grid_id": best_grid_id,
                    "station_name": closest_meta.get("station_name", "Copernicus CAMS (~45 km)"),
                    "data_source_type": DataSourceType.MODEL_ESTIMATE.value,
                    "lat": float(closest_meta["returned_lat"]),
                    "lon": float(closest_meta["returned_lon"]),
                    "returned_lat": float(closest_meta["returned_lat"]),
                    "returned_lon": float(closest_meta["returned_lon"]),
                    "age_hr": min(cams_age, 3.0),
                    "pm25": float(closest_polls["pm25"]),
                    "is_multi_pollutant": len(closest_polls) >= 3,
                }
            )

        # Upcoming 24h CAMS slots
        future_ts = [ts for ts in sorted_ts if (parse_utc_timestamp(ts) or now_dt) >= now_dt]
        window_ts = (future_ts or sorted_ts[-24:])[:24]
        for ts in window_ts:
            slot_entry = grid_slots[ts]
            slot_polls = slot_entry["pollutants"]
            slot_meta = slot_entry["meta"]
            naqi = compute_naqi(slot_polls, data_source_type=DataSourceType.MODEL_ESTIMATE.value)
            cams_hourly_slots.append(
                {
                    "hour_ts": ts,
                    "metric_basis": naqi["metric_basis"],
                    "exposure_band": naqi["exposure_band"],
                    "aqi": naqi["overall_aqi"],
                    "pm25": slot_polls.get("pm25"),
                    "confidence_tier": ConfidenceTier.LOW.value,
                    "data_source_type": DataSourceType.MODEL_ESTIMATE.value,
                    "wind_speed_10m": slot_meta.get("wind_speed_10m"),
                    "visibility": slot_meta.get("visibility"),
                }
            )

    return graph_sources, station_naqi_map, cams_hourly_slots


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    event = event or {}
    bucket = os.environ["DATA_BUCKET"]
    runs_table_name = os.environ["RUNS_TABLE"]
    dlq_url = os.environ.get("DLQ_URL", "")
    run_id = str(event.get("run_id") or f"run-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}")
    now_dt = datetime.now(timezone.utc)
    now_iso = format_utc_iso(now_dt)
    dt_today = now_iso[:10]

    grounds = _load_grounds()
    df_silver = _read_silver_df(bucket)
    silver_records = df_silver.where(pd.notnull(df_silver), None).to_dict(orient="records") if not df_silver.empty else []

    assessments_by_persona: dict[str, list[dict[str, Any]]] = {Persona.ELDER.value: [], Persona.CRICKET.value: []}
    graphs_by_ground: dict[str, dict[str, Any]] = {}
    windows_by_persona: dict[str, dict[str, Any]] = {Persona.ELDER.value: {}, Persona.CRICKET.value: {}}
    gold_assessment_rows: list[dict[str, Any]] = []
    gold_window_rows: list[dict[str, Any]] = []

    for g in grounds:
        gid = g["ground_id"]
        h3_info = index_ground_h3(float(g["lat"]), float(g["lon"]))
        graph_sources, station_naqi_map, cams_slots = _build_sources_for_ground(g, silver_records, now_dt)
        conf = assess_ground_confidence(float(g["lat"]), float(g["lon"]), graph_sources)

        primary_edge = conf["edges"][0] if conf["edges"] else None
        is_stale_fallback = bool(primary_edge and primary_edge["age_hr"] > 6.0)

        # Determine exposure_band, aqi, metric_basis, and pm25 from primary source
        naqi_result: dict[str, Any]
        if primary_edge and primary_edge["data_source_type"] == DataSourceType.LIVE.value and primary_edge["station_id"] in station_naqi_map:
            st_info = station_naqi_map[primary_edge["station_id"]]
            naqi_result = st_info["naqi"]
            if naqi_result["status"] == "OK":
                exposure_band = naqi_result["exposure_band"]
                overall_aqi = naqi_result["overall_aqi"]
                metric_basis = naqi_result["metric_basis"]
            else:
                exposure_band = naqi_result["proxy_exposure_band"]
                overall_aqi = naqi_result["proxy_aqi"]
                metric_basis = naqi_result["metric_basis"]
            pm25_val = st_info["poll_vals"].get("pm25")
        elif cams_slots:
            first_slot = cams_slots[0]
            exposure_band = first_slot["exposure_band"]
            overall_aqi = first_slot["aqi"]
            metric_basis = first_slot["metric_basis"]
            pm25_val = first_slot.get("pm25")
            naqi_result = compute_naqi({"pm25": pm25_val} if pm25_val is not None else {}, data_source_type=DataSourceType.MODEL_ESTIMATE.value)
        else:
            exposure_band = None
            overall_aqi = None
            metric_basis = MetricBasis.INSUFFICIENT_FOR_NAQI.value
            pm25_val = None
            naqi_result = compute_naqi({})

        latest_weather = {
            "wind_speed_10m": cams_slots[0].get("wind_speed_10m") if cams_slots else None,
            "visibility": cams_slots[0].get("visibility") if cams_slots else None,
        }
        trend_3h = None
        if len(cams_slots) >= 2 and cams_slots[0].get("pm25") is not None and cams_slots[1].get("pm25") is not None:
            trend_3h = round(float(cams_slots[1]["pm25"]) - float(cams_slots[0]["pm25"]), 2)

        last_updated_age_min = round(conf["freshest_age_hr"] * 60.0, 1) if conf["freshest_age_hr"] is not None else None

        graphs_by_ground[gid] = {
            "ground_id": gid,
            "ground_name": g["name"],
            "lat": g["lat"],
            "lon": g["lon"],
            **h3_info,
            **conf,
        }

        for persona_val in (Persona.ELDER.value, Persona.CRICKET.value):
            window_scan = scan_24h_windows(cams_slots, persona=persona_val, ground=g)
            windows_by_persona[persona_val][gid] = window_scan
            for slot in window_scan["slots"]:
                gold_window_rows.append(
                    {
                        "ground_id": gid,
                        "persona": persona_val,
                        "hour_ts": slot["hour_ts"],
                        "metric_basis": slot["metric_basis"],
                        "exposure_band": slot["exposure_band"],
                        "verdict": slot["verdict"],
                        "pm25": slot["pm25"],
                        "aqi": slot["aqi"],
                        "dt": dt_today,
                    }
                )

            cricket_bands = (
                [exposure_band, cams_slots[1]["exposure_band"]]
                if persona_val == Persona.CRICKET.value and len(cams_slots) >= 2
                else [exposure_band]
            )
            verdict_info = evaluate_persona_verdict(
                ground=g,
                exposure_band=exposure_band,
                confidence_tier=conf["confidence_tier"],
                persona=persona_val,
                weather=latest_weather,
                pm25=pm25_val,
                trend_3h=trend_3h,
                hourly_window_bands=cricket_bands,
                data_source_type=conf["data_source_type"],
                is_stale_fallback=is_stale_fallback,
            )

            assessment = {
                **g,
                **h3_info,
                "persona": persona_val,
                "exposure_band": verdict_info["evaluated_band"],
                "target_hour_band": exposure_band,
                "aqi": overall_aqi,
                "pm25": pm25_val,
                "who_pm25_ratio": naqi_result.get("who_pm25_ratio"),
                "metric_basis": metric_basis,
                "confidence_tier": conf["confidence_tier"],
                "confidence_reason": conf["confidence_reason"],
                "data_source_type": conf["data_source_type"],
                "source_resolution_km": conf["source_resolution_km"],
                "attribution": conf["attribution"],
                "is_calibrated_probability": False,
                "cams_grid_bounds": conf.get("cams_grid_bounds"),
                "nearest_station_km": conf["nearest_station_km"],
                "freshest_age_hr": conf["freshest_age_hr"],
                "last_updated_age_min": last_updated_age_min,
                "verdict": verdict_info["verdict"],
                "flags": verdict_info["flags"],
                "advisory_note": verdict_info["advisory_note"],
                "best_window": window_scan.get("best_window"),
                "updated_at": now_iso,
            }
            assessments_by_persona[persona_val].append(assessment)
            gold_assessment_rows.append(
                {
                    "ground_id": gid,
                    "ground_name": g["name"],
                    "persona": persona_val,
                    "h3_res8": h3_info["h3_res8"],
                    "h3_res7": h3_info["h3_res7"],
                    "h3_res4_parent": h3_info["h3_res4_parent"],
                    "exposure_band": assessment["exposure_band"],
                    "confidence_tier": assessment["confidence_tier"],
                    "metric_basis": assessment["metric_basis"],
                    "data_source_type": assessment["data_source_type"],
                    "source_resolution_km": assessment["source_resolution_km"],
                    "aqi": assessment["aqi"],
                    "pm25": assessment["pm25"],
                    "who_pm25_ratio": assessment["who_pm25_ratio"],
                    "verdict": assessment["verdict"],
                    "dt": dt_today,
                }
            )

    # Graph 2 candidate reroutes for every ground + persona
    recommendations_by_persona: dict[str, dict[str, Any]] = {Persona.ELDER.value: {}, Persona.CRICKET.value: {}}
    gold_reroute_rows: list[dict[str, Any]] = []
    for persona_val in (Persona.ELDER.value, Persona.CRICKET.value):
        pool = assessments_by_persona[persona_val]
        for origin in pool:
            ranked = rank_candidates(origin, pool, persona=persona_val, max_km=DEFAULT_MAX_KM[persona_val])
            ranked["best_window"] = origin.get("best_window")
            recommendations_by_persona[persona_val][origin["ground_id"]] = ranked
            top_rec = ranked["recommendations"][0] if ranked["recommendations"] else None
            gold_reroute_rows.append(
                {
                    "origin_ground_id": origin["ground_id"],
                    "persona": persona_val,
                    "recommended_ground_id": top_rec["ground_id"] if top_rec else None,
                    "recommended_band": top_rec["exposure_band"] if top_rec else None,
                    "recommended_confidence": top_rec["confidence_tier"] if top_rec else None,
                    "straight_line_km": top_rec["straight_line_km"] if top_rec else None,
                    "fallback_promoted": ranked["fallback_promoted"],
                    "low_confidence_fallback_count": len(ranked["low_confidence_fallbacks"]),
                    "rejected_count": len(ranked["rejected"]),
                    "dt": dt_today,
                }
            )

    dlq_count = _get_dlq_count(dlq_url)
    metrics_payload = {
        "run_id": run_id,
        "updated_at": now_iso,
        "enable_unit_coercion": bool(event.get("enable_unit_coercion", False)),
        "bronze_count": int(event.get("bronze_row_count", 0)),
        "quarantine_count": int(event.get("quarantine_row_count", 0)),
        "recovered_count": int(event.get("recovered_count", 0)),
        "dlq_count": dlq_count,
        "silver_count": len(silver_records),
        "gold_count": len(gold_assessment_rows),
        "insufficient_for_naqi_count": int(event.get("insufficient_for_naqi_count", 0)),
        "quarantine_breakdown": event.get("quarantine_breakdown") or {},
    }

    dq_rows = [
        {
            "run_id": run_id,
            "updated_at": now_iso,
            "bronze_count": metrics_payload["bronze_count"],
            "quarantine_count": metrics_payload["quarantine_count"],
            "recovered_count": metrics_payload["recovered_count"],
            "dlq_count": dlq_count,
            "silver_count": metrics_payload["silver_count"],
            "gold_count": metrics_payload["gold_count"],
            "insufficient_for_naqi_count": metrics_payload["insufficient_for_naqi_count"],
            "enable_unit_coercion": metrics_payload["enable_unit_coercion"],
            "dt": dt_today,
        }
    ]

    # Write Gold Parquet datasets idempotently with explicit Glue-aligned dtypes
    gold_tables = {
        "gold/assessments/": (gold_assessment_rows, ["dt", "persona"]),
        "gold/reroutes/": (gold_reroute_rows, ["dt", "persona"]),
        "gold/windows/": (gold_window_rows, ["dt", "persona"]),
        "gold/dq_scorecard/": (dq_rows, ["dt"]),
    }
    for prefix, (rows, part_cols) in gold_tables.items():
        _delete_prefix(bucket, prefix)
        if rows:
            df_gold = pd.DataFrame(rows)
            for int_col in (
                "source_resolution_km",
                "aqi",
                "bronze_count",
                "quarantine_count",
                "recovered_count",
                "dlq_count",
                "silver_count",
                "gold_count",
                "insufficient_for_naqi_count",
                "low_confidence_fallback_count",
                "rejected_count",
            ):
                if int_col in df_gold.columns:
                    df_gold[int_col] = pd.to_numeric(df_gold[int_col], errors="coerce").astype("Int64")
            for float_col in ("pm25", "who_pm25_ratio", "straight_line_km"):
                if float_col in df_gold.columns:
                    df_gold[float_col] = pd.to_numeric(df_gold[float_col], errors="coerce").astype("float64")
            for bool_col in ("fallback_promoted", "enable_unit_coercion"):
                if bool_col in df_gold.columns:
                    df_gold[bool_col] = df_gold[bool_col].astype("bool")
            wr.s3.to_parquet(
                df=df_gold,
                path=f"s3://{bucket}/{prefix}",
                dataset=True,
                mode="overwrite",
                partition_cols=part_cols,
            )

    snapshot_key = "gold/snapshot/latest.json"
    snapshot_bundle = {
        "run_id": run_id,
        "updated_at": now_iso,
        "grounds": assessments_by_persona,
        "recommendations": recommendations_by_persona,
        "graphs": graphs_by_ground,
        "windows": windows_by_persona,
        "metrics": metrics_payload,
    }
    s3.put_object(
        Bucket=bucket,
        Key=snapshot_key,
        Body=json.dumps(snapshot_bundle, default=str).encode("utf-8"),
        ContentType="application/json",
    )

    dynamodb.Table(runs_table_name).update_item(
        Key={"pk": f"RUN#{run_id}", "sk": "META"},
        UpdateExpression="SET #status = :st, #ts = :ts, gold_count = :gc",
        ExpressionAttributeNames={"#status": "status", "#ts": "updated_at"},
        ExpressionAttributeValues={
            ":st": "GOLD_DONE",
            ":ts": now_iso,
            ":gc": len(gold_assessment_rows),
        },
    )

    return {
        "run_id": run_id,
        "snapshot_key": snapshot_key,
        "gold_count": len(gold_assessment_rows),
        "metrics": metrics_payload,
    }
