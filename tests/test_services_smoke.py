"""Smoke tests for Slice 2 Lambda handlers and infra definitions (AWS-free mocked boto3)."""

from __future__ import annotations

import importlib.util
import json
import os
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from botocore.exceptions import ClientError

os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
os.environ.setdefault("AWS_ACCESS_KEY_ID", "testing")
os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "testing")

ROOT_DIR = Path(__file__).resolve().parent.parent


def _load_handler(service_name: str):
    path = ROOT_DIR / "services" / service_name / "handler.py"
    spec = importlib.util.spec_from_file_location(f"services_{service_name}_handler", path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(module)
    return module


def test_statemachine_and_sam_template_valid():
    asl = json.loads((ROOT_DIR / "infra" / "statemachine.asl.json").read_text(encoding="utf-8"))
    assert asl["StartAt"] == "SilverClean"
    for state in ("SilverClean", "GoldScore", "PublishSnapshot", "RecordRunFailure", "FailExecution"):
        assert state in asl["States"]

    tpl_text = (ROOT_DIR / "infra" / "template.yaml").read_text(encoding="utf-8")
    for required_output in ("ApiUrl:", "DataBucketName:", "StateMachineArn:", "IngestQueueUrl:", "DlqUrl:"):
        assert required_output in tpl_text
    for route in ("/grounds", "/recommend", "/graph/ground/{ground_id}", "/windows/{ground_id}", "/pipeline/metrics", "/pipeline/ingest", "/pipeline/replay", "/pipeline/sql/{query_id}"):
        assert route in tpl_text
    # Ensure awswrangler/pandas/pyarrow are NOT listed as active packages in service requirements.txt
    for svc in ("fetcher", "ingester", "cleaner", "scorer", "publisher", "api"):
        req_lines = [
            line.strip().lower()
            for line in (ROOT_DIR / "services" / svc / "requirements.txt").read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]
        req_text = "\n".join(req_lines)
        assert "awswrangler" not in req_text
        assert "pyarrow" not in req_text
        assert "pandas" not in req_text


def test_ingester_never_dlqs_schema_rejects_and_flags_s3_errors():
    mod = _load_handler("ingester")
    os.environ["DATA_BUCKET"] = "test-bucket"
    os.environ["RUNS_TABLE"] = "test-runs"

    fake_s3 = MagicMock()
    fake_ddb = MagicMock()

    event = {
        "Records": [
            {
                "messageId": "msg-valid",
                "body": json.dumps(
                    {
                        "run_id": "run-1",
                        "record": {
                            "source": "openaq_v3",
                            "data_source_type": "LIVE",
                            "station_or_grid_id": "openaq-1",
                            "lat": 28.6,
                            "lon": 77.2,
                            "parameter": "pm25",
                            "value": 90.0,
                            "unit": "ug/m3",
                            "event_ts": "2026-12-19T06:00:00Z",
                        },
                    }
                ),
            },
            {
                "messageId": "msg-schema-reject",
                "body": json.dumps(
                    {
                        "run_id": "run-1",
                        "record": {
                            "source": "fault_injector",
                            "data_source_type": "FAULT_INJECTION",
                            "station_or_grid_id": "fault-1",
                            "lat": 28.6,
                            "lon": 77.2,
                            "parameter": "pm25",
                            "value": "82ug",
                            "unit": "",
                            "event_ts": "2026-12-19T06:00:00Z",
                        },
                    }
                ),
            },
        ]
    }

    with patch.object(mod, "s3", fake_s3), patch.object(mod, "dynamodb", fake_ddb):
        resp = mod.lambda_handler(event, None)
    assert resp == {"batchItemFailures": []}
    assert fake_s3.put_object.call_count == 2

    # Transient S3 failure only fails affected messageIds
    def fail_quarantine(**kwargs):
        if kwargs["Key"].startswith("quarantine/"):
            raise ClientError({"Error": {"Code": "SlowDown", "Message": "Retry"}}, "PutObject")

    fake_s3.put_object.side_effect = fail_quarantine
    with patch.object(mod, "s3", fake_s3), patch.object(mod, "dynamodb", fake_ddb):
        resp2 = mod.lambda_handler(event, None)
    assert resp2 == {"batchItemFailures": [{"itemIdentifier": "msg-schema-reject"}]}


def test_api_sql_allowlist_and_routes():
    mod = _load_handler("api")
    os.environ["ALLOWED_ORIGIN"] = "*"
    os.environ["SNAPSHOT_TABLE"] = "test-snap"
    os.environ["RUNS_TABLE"] = "test-runs"

    # Reject unknown query_id with HTTP 400
    resp_bad = mod.lambda_handler(
        {
            "requestContext": {"http": {"method": "GET"}},
            "rawPath": "/pipeline/sql/drop_table",
            "pathParameters": {"query_id": "drop_table"},
        },
        None,
    )
    assert resp_bad["statusCode"] == 400

    # Allow-listed query_id invokes Athena
    with patch.object(
        mod,
        "_run_athena_query",
        return_value={
            "query_id": "quarantine_breakdown",
            "QueryExecutionId": "qe-123",
            "status": "SUCCEEDED",
            "bytes_scanned": 1024,
            "columns": ["reason", "dt", "event_count"],
            "rows": [{"reason": "BAD_UNIT_FORMAT", "dt": "2026-12-19", "event_count": "1"}],
        },
    ):
        resp_ok = mod.lambda_handler(
            {
                "requestContext": {"http": {"method": "GET"}},
                "rawPath": "/pipeline/sql/quarantine_breakdown",
                "pathParameters": {"query_id": "quarantine_breakdown"},
            },
            None,
        )
    assert resp_ok["statusCode"] == 200
    payload = json.loads(resp_ok["body"])
    assert payload["QueryExecutionId"] == "qe-123"
    assert payload["bytes_scanned"] == 1024
