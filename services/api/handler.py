"""HTTP API Gateway Lambda: DynamoDB snapshot reads, async ingest/replay triggers, and allow-listed Athena SQL."""

from __future__ import annotations

import json
import os
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

import boto3

from shared.city_explore import explore_city_point, search_cities
from shared.confidence_ranker import rank_candidates
from shared.models import DEFAULT_MAX_KM, Persona

dynamodb = boto3.resource("dynamodb")
lambda_client = boto3.client("lambda")
sfn_client = boto3.client("stepfunctions")
athena_client = boto3.client("athena")
sqs_client = boto3.client("sqs")

ALLOWED_SQL_QUERIES: dict[str, str] = {
    "quarantine_breakdown": """
        SELECT reason, dt, COUNT(*) AS event_count
        FROM quarantine_events
        GROUP BY reason, dt
        ORDER BY event_count DESC, reason ASC
    """.strip(),
    "freshness_lag_p95": """
        SELECT data_source_type,
               COUNT(*) AS obs_count,
               ROUND(approx_percentile(lag_minutes, 0.95), 2) AS p95_lag_minutes,
               SUM(CASE WHEN is_late_arrival THEN 1 ELSE 0 END) AS late_count
        FROM silver_observations
        GROUP BY data_source_type
        ORDER BY data_source_type ASC
    """.strip(),
    "zone_exposure_rank": """
        SELECT ground_id,
               ground_name,
               h3_res7,
               exposure_band,
               confidence_tier,
               metric_basis,
               ROUND(pm25, 2) AS pm25,
               aqi
        FROM gold_assessments
        WHERE persona = 'elder'
        ORDER BY aqi ASC NULLS LAST, ground_id ASC
    """.strip(),
}


def _from_ddb(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return int(obj) if obj % 1 == 0 else float(obj)
    if isinstance(obj, dict):
        return {k: _from_ddb(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_from_ddb(v) for v in obj]
    return obj


def _response(status_code: int, body: Any) -> dict[str, Any]:
    origin = os.environ.get("ALLOWED_ORIGIN", "*")
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type,Authorization",
        },
        "body": json.dumps(_from_ddb(body), default=str),
    }


def _get_snapshot_item(pk: str, sk: str) -> dict[str, Any] | None:
    table = dynamodb.Table(os.environ["SNAPSHOT_TABLE"])
    resp = table.get_item(Key={"pk": pk, "sk": sk})
    return resp.get("Item")


def _parse_body(event: dict[str, Any]) -> dict[str, Any]:
    raw = event.get("body")
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    try:
        return json.loads(raw)
    except Exception:
        return {}


def _run_athena_query(query_id: str) -> dict[str, Any]:
    sql = ALLOWED_SQL_QUERIES[query_id]
    database = os.environ["GLUE_DATABASE"]
    workgroup = os.environ["ATHENA_WORKGROUP"]
    output_loc = f"s3://{os.environ['DATA_BUCKET']}/athena-results/"

    start_resp = athena_client.start_query_execution(
        QueryString=sql,
        QueryExecutionContext={"Database": database},
        ResultConfiguration={"OutputLocation": output_loc},
        WorkGroup=workgroup,
    )
    qid = start_resp["QueryExecutionId"]

    state = "QUEUED"
    stats: dict[str, Any] = {}
    reason = ""
    for _ in range(44):
        exec_resp = athena_client.get_query_execution(QueryExecutionId=qid)
        status_obj = exec_resp["QueryExecution"]["Status"]
        state = status_obj["State"]
        stats = exec_resp["QueryExecution"].get("Statistics") or {}
        if state in ("SUCCEEDED", "FAILED", "CANCELLED"):
            reason = status_obj.get("StateChangeReason", "")
            break
        time.sleep(0.5)

    if state != "SUCCEEDED":
        return {
            "query_id": query_id,
            "QueryExecutionId": qid,
            "status": state,
            "error": reason or f"Athena query finished with state {state}",
            "bytes_scanned": int(stats.get("DataScannedInBytes", 0)),
            "columns": [],
            "rows": [],
        }

    res_resp = athena_client.get_query_results(QueryExecutionId=qid, MaxResults=100)
    result_set = res_resp.get("ResultSet") or {}
    col_info = (result_set.get("ResultSetMetadata") or {}).get("ColumnInfo") or []
    columns = [c["Name"] for c in col_info]
    raw_rows = result_set.get("Rows") or []
    data_rows = []
    for row in raw_rows[1:]:
        vals = [cell.get("VarCharValue") for cell in (row.get("Data") or [])]
        data_rows.append(dict(zip(columns, vals)))

    return {
        "query_id": query_id,
        "QueryExecutionId": qid,
        "status": state,
        "bytes_scanned": int(stats.get("DataScannedInBytes", 0)),
        "columns": columns,
        "rows": data_rows,
    }


def lambda_handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    http_ctx = (event.get("requestContext") or {}).get("http") or {}
    method = str(http_ctx.get("method") or event.get("httpMethod") or "GET").upper()
    path = str(event.get("rawPath") or event.get("path") or "/").rstrip("/") or "/"
    query = event.get("queryStringParameters") or {}
    path_params = event.get("pathParameters") or {}

    if method == "OPTIONS":
        return _response(200, {"ok": True})

    # 1. GET /grounds?persona=elder|cricket
    if method == "GET" and path == "/grounds":
        persona = str(query.get("persona") or Persona.ELDER.value).lower()
        if persona not in (Persona.ELDER.value, Persona.CRICKET.value):
            return _response(400, {"error": "persona must be 'elder' or 'cricket'"})
        item = _get_snapshot_item(f"GROUND#{persona}", "ALL")
        if not item:
            return _response(200, {"persona": persona, "grounds": [], "note": "No snapshot published yet; run POST /pipeline/ingest and POST /pipeline/replay."})
        return _response(200, {"persona": persona, "run_id": item.get("run_id"), "updated_at": item.get("updated_at"), "grounds": item.get("payload", [])})

    # 2. GET /recommend?ground_id=<id>&persona=elder|cricket&max_km=<n>
    if method == "GET" and path == "/recommend":
        ground_id = str(query.get("ground_id") or "").strip()
        persona = str(query.get("persona") or Persona.ELDER.value).lower()
        if not ground_id:
            return _response(400, {"error": "ground_id query parameter is required"})
        if persona not in (Persona.ELDER.value, Persona.CRICKET.value):
            return _response(400, {"error": "persona must be 'elder' or 'cricket'"})

        max_km_raw = query.get("max_km")
        if max_km_raw is not None:
            try:
                max_km_val = float(max_km_raw)
            except ValueError:
                return _response(400, {"error": "max_km must be numeric"})
            grounds_item = _get_snapshot_item(f"GROUND#{persona}", "ALL")
            if not grounds_item:
                return _response(404, {"error": "No grounds snapshot published yet"})
            pool = _from_ddb(grounds_item.get("payload") or [])
            origin = next((g for g in pool if g["ground_id"] == ground_id), None)
            if not origin:
                return _response(404, {"error": f"Unknown ground_id '{ground_id}'"})
            if abs(max_km_val - DEFAULT_MAX_KM[persona]) > 1e-6:
                ranked = rank_candidates(origin, pool, persona=persona, max_km=max_km_val)
                ranked["best_window"] = origin.get("best_window")
                return _response(200, ranked)

        item = _get_snapshot_item(f"RECOMMEND#{persona}#{ground_id}", "LATEST")
        if not item:
            return _response(404, {"error": f"No recommendation snapshot for ground_id='{ground_id}', persona='{persona}'"})
        return _response(200, item.get("payload"))

    # 3. GET /graph/ground/{ground_id}
    if method == "GET" and path.startswith("/graph/ground/"):
        ground_id = str(path_params.get("ground_id") or path.split("/graph/ground/", 1)[1]).strip()
        item = _get_snapshot_item(f"GRAPH#{ground_id}", "LATEST")
        if not item:
            return _response(404, {"error": f"No graph snapshot for ground_id='{ground_id}'"})
        return _response(200, item.get("payload"))

    # 4. GET /windows/{ground_id}?persona=elder|cricket
    if method == "GET" and path.startswith("/windows/"):
        ground_id = str(path_params.get("ground_id") or path.split("/windows/", 1)[1]).strip()
        persona = str(query.get("persona") or Persona.ELDER.value).lower()
        if persona not in (Persona.ELDER.value, Persona.CRICKET.value):
            return _response(400, {"error": "persona must be 'elder' or 'cricket'"})
        item = _get_snapshot_item(f"WINDOWS#{persona}#{ground_id}", "LATEST")
        if not item:
            return _response(404, {"error": f"No windows snapshot for ground_id='{ground_id}', persona='{persona}'"})
        return _response(200, item.get("payload"))

    # 5. GET /pipeline/metrics
    if method == "GET" and path == "/pipeline/metrics":
        metrics_item = _get_snapshot_item("META#metrics", "LATEST")
        metrics_payload = _from_ddb(metrics_item.get("payload")) if metrics_item else {}

        dlq_url = os.environ.get("DLQ_URL", "")
        if dlq_url:
            try:
                attrs = sqs_client.get_queue_attributes(QueueUrl=dlq_url, AttributeNames=["ApproximateNumberOfMessages"]).get("Attributes") or {}
                metrics_payload["dlq_count"] = int(attrs.get("ApproximateNumberOfMessages", 0))
            except Exception:
                pass

        runs_resp = dynamodb.Table(os.environ["RUNS_TABLE"]).scan()
        recent_runs = sorted(
            _from_ddb(runs_resp.get("Items") or []),
            key=lambda r: str(r.get("updated_at") or ""),
            reverse=True,
        )[:10]

        return _response(
            200,
            {
                "metrics": metrics_payload,
                "recent_runs": recent_runs,
            },
        )

    # 6. POST /pipeline/ingest
    if method == "POST" and path == "/pipeline/ingest":
        body = _parse_body(event)
        inject_faults = bool(body.get("inject_faults", False))
        now_dt = datetime.now(timezone.utc)
        run_id = f"run-{now_dt.strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}"
        lambda_client.invoke(
            FunctionName=os.environ["FETCHER_FUNCTION_NAME"],
            InvocationType="Event",
            Payload=json.dumps({"run_id": run_id, "inject_faults": inject_faults, "trigger": "manual"}).encode("utf-8"),
        )
        return _response(
            202,
            {
                "status": "INGEST_TRIGGERED",
                "run_id": run_id,
                "inject_faults": inject_faults,
            },
        )

    # 7. POST /pipeline/replay
    if method == "POST" and path == "/pipeline/replay":
        body = _parse_body(event)
        enable_unit_coercion = bool(body.get("enable_unit_coercion", True))
        now_dt = datetime.now(timezone.utc)
        run_id = f"replay-{now_dt.strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}"
        sfn_input = {
            "run_id": run_id,
            "enable_unit_coercion": enable_unit_coercion,
            "trigger": "replay",
        }
        # Pre-register run metadata so Catch handler can update it if anything fails
        dynamodb.Table(os.environ["RUNS_TABLE"]).put_item(
            Item={
                "pk": f"RUN#{run_id}",
                "sk": "META",
                "run_id": run_id,
                "status": "RUNNING",
                "trigger": "replay",
                "enable_unit_coercion": enable_unit_coercion,
                "updated_at": now_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
        )
        sfn_resp = sfn_client.start_execution(
            stateMachineArn=os.environ["STATE_MACHINE_ARN"],
            name=run_id,
            input=json.dumps(sfn_input),
        )
        return _response(
            202,
            {
                "status": "REPLAY_STARTED",
                "run_id": run_id,
                "enable_unit_coercion": enable_unit_coercion,
                "executionArn": sfn_resp["executionArn"],
            },
        )

    # 8. GET /pipeline/sql/{query_id}
    if method == "GET" and path.startswith("/pipeline/sql/"):
        query_id = str(path_params.get("query_id") or path.split("/pipeline/sql/", 1)[1]).strip()
        if query_id not in ALLOWED_SQL_QUERIES:
            return _response(
                400,
                {
                    "error": f"Unsupported query_id '{query_id}'",
                    "allowed_query_ids": sorted(ALLOWED_SQL_QUERIES.keys()),
                },
            )
        result = _run_athena_query(query_id)
        code = 200 if result["status"] == "SUCCEEDED" else 500
        return _response(code, result)

    # 9. GET /cities/search?q=<name>
    if method == "GET" and path == "/cities/search":
        q = str(query.get("q") or "").strip()
        if len(q) < 2:
            return _response(400, {"error": "Query parameter 'q' must be at least 2 characters."})
        try:
            results = search_cities(q, count=5)
            return _response(200, {"results": results})
        except Exception as exc:
            return _response(502, {"error": f"City geocoding lookup failed: {exc}"})

    # 10. GET /explore?city=<name>&persona=elder|cricket[&lat=...&lon=...&label=...]
    if method == "GET" and path == "/explore":
        city = query.get("city")
        label = query.get("label")
        admin1 = query.get("admin1")
        country = query.get("country")
        tz_name = query.get("timezone")
        persona = str(query.get("persona") or Persona.ELDER.value).strip().lower()
        if persona not in (Persona.ELDER.value, Persona.CRICKET.value):
            return _response(400, {"error": "persona must be 'elder' or 'cricket'"})

        lat_val: float | None = None
        lon_val: float | None = None
        lat_raw = query.get("lat")
        lon_raw = query.get("lon")
        if lat_raw is not None or lon_raw is not None:
            if lat_raw is None or lon_raw is None:
                return _response(400, {"error": "Both lat and lon must be provided together."})
            try:
                lat_val = float(lat_raw)
                lon_val = float(lon_raw)
            except (TypeError, ValueError):
                return _response(400, {"error": "lat and lon must be valid numbers."})
            if not (-90.0 <= lat_val <= 90.0) or not (-180.0 <= lon_val <= 180.0):
                return _response(400, {"error": "lat must be in [-90, 90] and lon in [-180, 180]."})
        elif not city or not str(city).strip():
            return _response(400, {"error": "city query parameter (or lat/lon) is required."})

        try:
            payload = explore_city_point(
                city=str(city).strip() if city else None,
                persona=persona,
                lat=lat_val,
                lon=lon_val,
                label=str(label).strip() if label else None,
                admin1=str(admin1).strip() if admin1 else None,
                country=str(country).strip() if country else None,
                tz_name=str(tz_name).strip() if tz_name else None,
            )
            return _response(200, payload)
        except LookupError as exc:
            return _response(404, {"error": str(exc)})
        except ValueError as exc:
            return _response(400, {"error": str(exc)})
        except Exception as exc:
            return _response(502, {"error": f"Live air-quality lookup failed: {exc}"})

    return _response(404, {"error": f"Route not found: {method} {path}"})
