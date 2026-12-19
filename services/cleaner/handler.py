"""Cleaner Lambda (Step Functions Step 1): reads Bronze (+ Quarantine on replay), dedups on event_id, writes Silver Parquet."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from typing import Any

import awswrangler as wr
import boto3
import pandas as pd

from shared.confidence_ranker import compute_cams_grid_bounds, index_ground_h3
from shared.cpcb_naqi import compute_naqi
from shared.models import DataSourceType
from shared.schema_validator import format_utc_iso, validate_observation

s3 = boto3.client("s3")
dynamodb = boto3.resource("dynamodb")


def _list_keys(bucket: str, prefix: str) -> list[str]:
    keys: list[str] = []
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        for obj in page.get("Contents") or []:
            key = obj["Key"]
            if key.endswith(".jsonl") or key.endswith(".json"):
                keys.append(key)
    return keys


def _delete_prefix(bucket: str, prefix: str) -> None:
    paginator = s3.get_paginator("list_objects_v2")
    for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
        objs = [{"Key": o["Key"]} for o in (page.get("Contents") or [])]
        if objs:
            s3.delete_objects(Bucket=bucket, Delete={"Objects": objs})


def _read_jsonl(bucket: str, key: str) -> list[dict[str, Any]]:
    body = s3.get_object(Bucket=bucket, Key=key)["Body"].read().decode("utf-8")
    rows: list[dict[str, Any]] = []
    for line in body.splitlines():
        line = line.strip()
        if line:
            rows.append(json.loads(line))
    return rows


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    event = event or {}
    bucket = os.environ["DATA_BUCKET"]
    runs_table_name = os.environ["RUNS_TABLE"]
    run_id = str(event.get("run_id") or f"run-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}")
    enable_unit_coercion = bool(event.get("enable_unit_coercion", False))
    now_iso = format_utc_iso(datetime.now(timezone.utc))

    bronze_keys = _list_keys(bucket, "bronze/")
    quarantine_keys = _list_keys(bucket, "quarantine/")

    dedup_map: dict[str, dict[str, Any]] = {}
    bronze_row_count = 0
    quarantine_row_count = 0
    recovered_count = 0
    quarantine_breakdown: dict[str, int] = {}

    for key in bronze_keys:
        for row in _read_jsonl(bucket, key):
            bronze_row_count += 1
            valid, _ = validate_observation(
                row,
                enable_unit_coercion=enable_unit_coercion,
                ingest_ts=row.get("ingest_ts"),
            )
            if valid:
                dedup_map[valid["event_id"]] = valid

    for key in quarantine_keys:
        for q_row in _read_jsonl(bucket, key):
            quarantine_row_count += 1
            reason = str(q_row.get("reason") or "UNKNOWN")
            quarantine_breakdown[reason] = quarantine_breakdown.get(reason, 0) + 1
            if enable_unit_coercion:
                raw_rec = q_row.get("raw_record") or {}
                valid, _ = validate_observation(
                    raw_rec,
                    enable_unit_coercion=True,
                    ingest_ts=q_row.get("ingest_ts"),
                )
                if valid:
                    if valid["event_id"] not in dedup_map:
                        recovered_count += 1
                    dedup_map[valid["event_id"]] = valid

    silver_rows: list[dict[str, Any]] = []
    for ev in sorted(dedup_map.values(), key=lambda r: (r["event_ts"], r["station_or_grid_id"], r["parameter"], r["event_id"])):
        h3_info = index_ground_h3(float(ev["lat"]), float(ev["lon"]))
        cams_bounds = None
        if ev.get("data_source_type") == DataSourceType.MODEL_ESTIMATE.value:
            rlat = float(ev.get("returned_lat", ev["lat"]))
            rlon = float(ev.get("returned_lon", ev["lon"]))
            cams_bounds = json.dumps(compute_cams_grid_bounds(rlat, rlon))

        silver_rows.append(
            {
                "event_id": ev["event_id"],
                "source": ev["source"],
                "data_source_type": ev["data_source_type"],
                "station_or_grid_id": ev["station_or_grid_id"],
                "station_name": ev["station_name"],
                "lat": float(ev["lat"]),
                "lon": float(ev["lon"]),
                "returned_lat": float(ev.get("returned_lat", ev["lat"])),
                "returned_lon": float(ev.get("returned_lon", ev["lon"])),
                "parameter": ev["parameter"],
                "value": float(ev["value"]),
                "unit": ev["unit"],
                "event_ts": ev["event_ts"],
                "ingest_ts": ev["ingest_ts"],
                "lag_minutes": float(ev["lag_minutes"]),
                "is_late_arrival": bool(ev["is_late_arrival"]),
                "unit_coerced": bool(ev.get("unit_coerced", False)),
                "h3_res8": h3_info["h3_res8"],
                "h3_res7": h3_info["h3_res7"],
                "h3_res4_parent": h3_info["h3_res4_parent"],
                "res4_role": h3_info["res4_role"],
                "cams_grid_bounds": cams_bounds,
                "source_resolution_km": int(ev.get("source_resolution_km", 45 if ev["data_source_type"] == "MODEL_ESTIMATE" else 0)),
                "attribution": str(ev.get("attribution", "")),
                "wind_speed_10m": float(ev["wind_speed_10m"]) if ev.get("wind_speed_10m") is not None else None,
                "visibility": float(ev["visibility"]) if ev.get("visibility") is not None else None,
                "temperature_2m": float(ev["temperature_2m"]) if ev.get("temperature_2m") is not None else None,
                "relative_humidity_2m": float(ev["relative_humidity_2m"]) if ev.get("relative_humidity_2m") is not None else None,
                "weather_code": int(ev["weather_code"]) if ev.get("weather_code") is not None else None,
                "dt": ev["dt"],
            }
        )

    # Count stations failing the CPCB NAQI completeness gate for DQ observability
    station_polls: dict[tuple[str, str], dict[str, set[str]]] = {}
    station_latest: dict[tuple[str, str], dict[str, float]] = {}
    for sr in silver_rows:
        if sr["data_source_type"] == DataSourceType.LIVE.value:
            key = (sr["station_or_grid_id"], sr["dt"])
            station_polls.setdefault(key, {}).setdefault(sr["parameter"], set()).add(sr["event_ts"][:13])
            station_latest.setdefault(key, {})[sr["parameter"]] = sr["value"]

    insufficient_for_naqi_count = 0
    for key, vals in station_latest.items():
        counts = {p: len(hrs) for p, hrs in station_polls[key].items()}
        naqi_check = compute_naqi(vals, data_source_type=DataSourceType.LIVE.value, observation_counts=counts)
        if naqi_check["status"] == "INSUFFICIENT_FOR_NAQI":
            insufficient_for_naqi_count += 1

    silver_prefix = "silver/observations/"
    _delete_prefix(bucket, silver_prefix)

    silver_s3_path = f"s3://{bucket}/{silver_prefix}"
    if silver_rows:
        df = pd.DataFrame(silver_rows)
        for col in ("lat", "lon", "returned_lat", "returned_lon", "value", "lag_minutes", "wind_speed_10m", "visibility", "temperature_2m", "relative_humidity_2m"):
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors="coerce").astype("float64")
        for col in ("source_resolution_km", "weather_code"):
            if col in df.columns:
                df[col] = pd.to_numeric(df[col], errors="coerce").astype("Int64")
        for col in ("is_late_arrival", "unit_coerced"):
            if col in df.columns:
                df[col] = df[col].astype("bool")
        wr.s3.to_parquet(
            df=df,
            path=silver_s3_path,
            dataset=True,
            mode="overwrite",
            partition_cols=["dt", "data_source_type"],
        )

    dynamodb.Table(runs_table_name).update_item(
        Key={"pk": f"RUN#{run_id}", "sk": "META"},
        UpdateExpression="SET #status = :st, #ts = :ts, silver_row_count = :sc, recovered_count = :rc, enable_unit_coercion = :uc",
        ExpressionAttributeNames={"#status": "status", "#ts": "updated_at"},
        ExpressionAttributeValues={
            ":st": "SILVER_DONE",
            ":ts": now_iso,
            ":sc": len(silver_rows),
            ":rc": recovered_count,
            ":uc": enable_unit_coercion,
        },
    )

    return {
        "run_id": run_id,
        "enable_unit_coercion": enable_unit_coercion,
        "silver_prefix": silver_s3_path,
        "bronze_row_count": bronze_row_count,
        "quarantine_row_count": quarantine_row_count,
        "recovered_count": recovered_count,
        "silver_row_count": len(silver_rows),
        "insufficient_for_naqi_count": insufficient_for_naqi_count,
        "quarantine_breakdown": quarantine_breakdown,
    }
