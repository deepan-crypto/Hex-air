"""Ingester Lambda: SQS partial-batch consumer writing immutable Bronze & Quarantine NDJSON to S3."""

from __future__ import annotations

import json
import os
import uuid
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

import boto3
from botocore.exceptions import ClientError

from shared.schema_validator import format_utc_iso, validate_observation

s3 = boto3.client("s3")
dynamodb = boto3.resource("dynamodb")


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    bucket = os.environ["DATA_BUCKET"]
    runs_table_name = os.environ["RUNS_TABLE"]
    now_iso = format_utc_iso(datetime.now(timezone.utc))
    batch_uid = uuid.uuid4().hex[:10]

    bronze_groups: dict[tuple[str, str, str], list[tuple[str, str]]] = defaultdict(list)
    quarantine_groups: dict[tuple[str, str, str], list[tuple[str, str]]] = defaultdict(list)
    run_counters: dict[str, dict[str, int]] = defaultdict(lambda: {"bronze": 0, "quarantine": 0})
    failed_message_ids: set[str] = set()

    for sqs_record in event.get("Records") or []:
        msg_id = sqs_record["messageId"]
        try:
            envelope = json.loads(sqs_record["body"])
        except Exception:
            envelope = {"run_id": "unknown", "record": {"raw_body": sqs_record.get("body")}}

        if isinstance(envelope, dict) and "record" in envelope:
            run_id = str(envelope.get("run_id") or "manual")
            raw_obs = envelope["record"]
            ingest_ts = str(envelope.get("ingest_requested_ts") or now_iso)
        else:
            run_id = "direct"
            raw_obs = envelope
            ingest_ts = now_iso

        valid, quar = validate_observation(raw_obs, enable_unit_coercion=False, ingest_ts=ingest_ts)
        if valid is not None:
            key_tuple = (valid["source"], valid["dt"], run_id)
            bronze_groups[key_tuple].append((msg_id, json.dumps(valid)))
            run_counters[run_id]["bronze"] += 1
        elif quar is not None:
            dt_part = now_iso[:10]
            if isinstance(raw_obs, dict) and isinstance(raw_obs.get("event_ts"), str) and len(raw_obs["event_ts"]) >= 10:
                dt_part = raw_obs["event_ts"][:10]
            key_tuple = (quar["reason"], dt_part, run_id)
            quarantine_groups[key_tuple].append((msg_id, json.dumps(quar)))
            run_counters[run_id]["quarantine"] += 1

    # Write immutable Bronze NDJSON objects
    for (source, dt_part, run_id), rows in bronze_groups.items():
        s3_key = f"bronze/source={source}/dt={dt_part}/run={run_id}-{batch_uid}.jsonl"
        body = "\n".join(line for _, line in rows) + "\n"
        try:
            s3.put_object(Bucket=bucket, Key=s3_key, Body=body.encode("utf-8"), ContentType="application/x-ndjson")
        except ClientError:
            for msg_id, _ in rows:
                failed_message_ids.add(msg_id)

    # Write Quarantine NDJSON objects (schema rejects NEVER fail the SQS message unless S3 fails)
    for (reason, dt_part, run_id), rows in quarantine_groups.items():
        s3_key = f"quarantine/reason={reason}/dt={dt_part}/run={run_id}-{batch_uid}.jsonl"
        body = "\n".join(line for _, line in rows) + "\n"
        try:
            s3.put_object(Bucket=bucket, Key=s3_key, Body=body.encode("utf-8"), ContentType="application/x-ndjson")
        except ClientError:
            for msg_id, _ in rows:
                failed_message_ids.add(msg_id)

    table = dynamodb.Table(runs_table_name)
    for run_id, counts in run_counters.items():
        try:
            table.update_item(
                Key={"pk": f"RUN#{run_id}", "sk": "META"},
                UpdateExpression="SET #ts = :ts ADD bronze_count :b, quarantine_count :q",
                ExpressionAttributeNames={"#ts": "updated_at"},
                ExpressionAttributeValues={
                    ":ts": now_iso,
                    ":b": counts["bronze"],
                    ":q": counts["quarantine"],
                },
            )
        except Exception:
            pass

    return {
        "batchItemFailures": [{"itemIdentifier": mid} for mid in sorted(failed_message_ids)]
    }
