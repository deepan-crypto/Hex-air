"""Publisher Lambda (Step Functions Step 3): writes partitioned Gold snapshots and metrics to DynamoDB."""

from __future__ import annotations

import json
import math
import os
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import boto3

s3 = boto3.client("s3")
dynamodb = boto3.resource("dynamodb")


def _to_ddb(obj: Any) -> Any:
    """Recursively convert floats to Decimal for DynamoDB compatibility."""
    if isinstance(obj, bool) or obj is None:
        return obj
    if isinstance(obj, float):
        if not math.isfinite(obj):
            return None
        return Decimal(str(obj))
    if isinstance(obj, dict):
        return {str(k): _to_ddb(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_to_ddb(v) for v in obj]
    return obj


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    event = event or {}
    bucket = os.environ["DATA_BUCKET"]
    snapshot_table_name = os.environ["SNAPSHOT_TABLE"]
    runs_table_name = os.environ["RUNS_TABLE"]

    snapshot_key = str(event.get("snapshot_key") or "gold/snapshot/latest.json")
    run_id = str(event.get("run_id") or "unknown")
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    raw_bytes = s3.get_object(Bucket=bucket, Key=snapshot_key)["Body"].read().decode("utf-8")
    bundle = json.loads(raw_bytes)

    snap_table = dynamodb.Table(snapshot_table_name)
    items_written = 0

    with snap_table.batch_writer() as batch:
        for persona, grounds_list in (bundle.get("grounds") or {}).items():
            batch.put_item(
                Item=_to_ddb(
                    {
                        "pk": f"GROUND#{persona}",
                        "sk": "ALL",
                        "run_id": run_id,
                        "updated_at": now_iso,
                        "payload": grounds_list,
                    }
                )
            )
            items_written += 1

        for persona, rec_map in (bundle.get("recommendations") or {}).items():
            for ground_id, rec_payload in rec_map.items():
                batch.put_item(
                    Item=_to_ddb(
                        {
                            "pk": f"RECOMMEND#{persona}#{ground_id}",
                            "sk": "LATEST",
                            "run_id": run_id,
                            "updated_at": now_iso,
                            "payload": rec_payload,
                        }
                    )
                )
                items_written += 1

        for ground_id, graph_payload in (bundle.get("graphs") or {}).items():
            batch.put_item(
                Item=_to_ddb(
                    {
                        "pk": f"GRAPH#{ground_id}",
                        "sk": "LATEST",
                        "run_id": run_id,
                        "updated_at": now_iso,
                        "payload": graph_payload,
                    }
                )
            )
            items_written += 1

        for persona, win_map in (bundle.get("windows") or {}).items():
            for ground_id, win_payload in win_map.items():
                batch.put_item(
                    Item=_to_ddb(
                        {
                            "pk": f"WINDOWS#{persona}#{ground_id}",
                            "sk": "LATEST",
                            "run_id": run_id,
                            "updated_at": now_iso,
                            "payload": win_payload,
                        }
                    )
                )
                items_written += 1

        batch.put_item(
            Item=_to_ddb(
                {
                    "pk": "META#metrics",
                    "sk": "LATEST",
                    "run_id": run_id,
                    "updated_at": now_iso,
                    "payload": bundle.get("metrics") or {},
                }
            )
        )
        items_written += 1

    dynamodb.Table(runs_table_name).update_item(
        Key={"pk": f"RUN#{run_id}", "sk": "META"},
        UpdateExpression="SET #status = :st, #ts = :ts, items_published = :ic",
        ExpressionAttributeNames={"#status": "status", "#ts": "updated_at"},
        ExpressionAttributeValues={
            ":st": "SUCCEEDED",
            ":ts": now_iso,
            ":ic": items_written,
        },
    )

    return {
        "run_id": run_id,
        "status": "SUCCEEDED",
        "items_published": items_written,
        "updated_at": now_iso,
    }
