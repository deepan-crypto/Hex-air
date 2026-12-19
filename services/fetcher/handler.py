"""Fetcher Lambda: pulls OpenAQ v3 + Open-Meteo AQ/Weather + optional fault batch -> SQS."""

from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from typing import Any

import boto3

from shared.schema_validator import format_utc_iso
from shared.sources import (
    fetch_open_meteo_air_quality,
    fetch_open_meteo_weather,
    fetch_openaq_delhi,
    generate_fault_batch,
)

sqs = boto3.client("sqs")
dynamodb = boto3.resource("dynamodb")

CAMS_SAMPLE_COORDS = [
    ("cams-central-delhi", 28.6139, 77.2090),
    ("cams-gurugram", 28.4426, 77.0434),
    ("cams-east-delhi", 28.6612, 77.3114),
]


def _send_sqs_batches(queue_url: str, messages: list[dict[str, Any]]) -> int:
    sent = 0
    for start in range(0, len(messages), 10):
        chunk = messages[start : start + 10]
        entries = [
            {
                "Id": str(idx),
                "MessageBody": json.dumps(msg, default=str),
            }
            for idx, msg in enumerate(chunk)
        ]
        resp = sqs.send_message_batch(QueueUrl=queue_url, Entries=entries)
        failed = resp.get("Failed") or []
        sent += len(chunk) - len(failed)
        if failed:
            raise RuntimeError(f"SQS send_message_batch partial failure: {failed}")
    return sent


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    event = event or {}
    now_dt = datetime.now(timezone.utc)
    now_iso = format_utc_iso(now_dt)

    run_id = str(event.get("run_id") or f"run-{now_dt.strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}")
    trigger = str(event.get("trigger") or ("schedule" if event.get("source") == "aws.events" else "manual"))
    inject_faults = bool(event.get("inject_faults", False))

    queue_url = os.environ["INGEST_QUEUE_URL"]
    runs_table_name = os.environ["RUNS_TABLE"]

    primary_key = os.environ.get("OPENAQ_API_KEY", "")
    backup_key = os.environ.get("OPENAQ_API_KEY_BACKUP", "")

    openaq_records, openaq_meta = fetch_openaq_delhi(
        primary_key=primary_key,
        backup_key=backup_key,
        max_locations=10,
        lookback_hours=24,
        reference_dt=now_dt,
    )

    weather_by_ts: dict[str, dict[str, Any]] = {}
    try:
        weather_by_ts = fetch_open_meteo_weather(28.6139, 77.2090)
    except Exception:
        weather_by_ts = {}

    cams_records: list[dict[str, Any]] = []
    for grid_id, lat, lon in CAMS_SAMPLE_COORDS:
        try:
            rows = fetch_open_meteo_air_quality(lat=lat, lon=lon, grid_id=grid_id)
            for r in rows:
                wx = weather_by_ts.get(r["event_ts"])
                if wx:
                    r.update(wx)
            cams_records.extend(rows)
        except Exception:
            continue

    fault_records = generate_fault_batch(reference_ts=now_iso) if inject_faults else []

    all_records = openaq_records + cams_records + fault_records
    wrapped = [
        {
            "run_id": run_id,
            "trigger": trigger,
            "ingest_requested_ts": now_iso,
            "record": rec,
        }
        for rec in all_records
    ]

    sent_count = _send_sqs_batches(queue_url, wrapped)

    table = dynamodb.Table(runs_table_name)
    table.put_item(
        Item={
            "pk": f"RUN#{run_id}",
            "sk": "META",
            "run_id": run_id,
            "status": "INGEST_DISPATCHED",
            "trigger": trigger,
            "inject_faults": inject_faults,
            "dispatched_count": sent_count,
            "openaq_count": len(openaq_records),
            "cams_count": len(cams_records),
            "fault_count": len(fault_records),
            "openaq_meta": openaq_meta,
            "bronze_count": 0,
            "quarantine_count": 0,
            "updated_at": now_iso,
        }
    )

    return {
        "run_id": run_id,
        "trigger": trigger,
        "dispatched_count": sent_count,
        "openaq_meta": openaq_meta,
        "fault_count": len(fault_records),
    }
