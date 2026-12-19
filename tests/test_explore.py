"""Unit tests for /cities/search and /explore (Check Any City live lookup)."""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

import pytest

os.environ.setdefault("AWS_DEFAULT_REGION", "ap-south-1")
os.environ.setdefault("AWS_ACCESS_KEY_ID", "testing")
os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "testing")

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from shared import city_explore  # noqa: E402
from services.api import handler as api_handler  # noqa: E402


@pytest.fixture(autouse=True)
def _reset_cache():
    city_explore.clear_explore_cache()
    yield
    city_explore.clear_explore_cache()


def _sample_cams_aq(lat: float = 12.97, lon: float = 77.59, co_ug: float = 2000.0) -> dict:
    times = [f"2026-12-19T{h:02d}:00" for h in range(24)] + [f"2026-12-20T{h:02d}:00" for h in range(24)]
    n = len(times)
    return {
        "latitude": 12.8,
        "longitude": 77.6,
        "current_units": {
            "pm2_5": "µg/m³",
            "pm10": "µg/m³",
            "nitrogen_dioxide": "µg/m³",
            "sulphur_dioxide": "µg/m³",
            "carbon_monoxide": "µg/m³",
            "ozone": "µg/m³",
        },
        "current": {
            "time": "2026-12-19T12:00",
            "pm2_5": 42.0,
            "pm10": 68.0,
            "nitrogen_dioxide": 22.0,
            "sulphur_dioxide": 8.0,
            "carbon_monoxide": co_ug,
            "ozone": 45.0,
        },
        "hourly_units": {
            "pm2_5": "µg/m³",
            "pm10": "µg/m³",
            "nitrogen_dioxide": "µg/m³",
            "sulphur_dioxide": "µg/m³",
            "carbon_monoxide": "µg/m³",
            "ozone": "µg/m³",
        },
        "hourly": {
            "time": times,
            "pm2_5": [35.0 + (i % 6) * 10.0 for i in range(n)],
            "pm10": [60.0 + (i % 6) * 10.0 for i in range(n)],
            "nitrogen_dioxide": [20.0] * n,
            "sulphur_dioxide": [8.0] * n,
            "carbon_monoxide": [co_ug] * n,
            "ozone": [40.0] * n,
        },
    }


def _sample_wx() -> dict:
    times = [f"2026-12-19T{h:02d}:00" for h in range(24)] + [f"2026-12-20T{h:02d}:00" for h in range(24)]
    n = len(times)
    return {
        "current": {
            "temperature_2m": 24.5,
            "relative_humidity_2m": 58,
            "wind_speed_10m": 3.4,
            "visibility": 900.0,
            "weather_code": 2,
        },
        "hourly": {
            "time": times,
            "temperature_2m": [24.0] * n,
            "relative_humidity_2m": [60] * n,
            "wind_speed_10m": [4.0] * n,
            "visibility": [1500.0] * n,
            "weather_code": [2] * n,
        },
    }


def test_cities_search_rejects_short_query_and_normalizes_results():
    short_resp = api_handler.lambda_handler(
        {"rawPath": "/cities/search", "requestContext": {"http": {"method": "GET"}}, "queryStringParameters": {"q": "B"}},
        None,
    )
    assert short_resp["statusCode"] == 400

    with patch("shared.city_explore._http_get_json") as mock_get:
        mock_get.return_value = {
            "results": [
                {
                    "name": "Bengaluru",
                    "admin1": "Karnataka",
                    "country": "India",
                    "country_code": "IN",
                    "latitude": 12.97194,
                    "longitude": 77.59369,
                    "timezone": "Asia/Kolkata",
                    "elevation": 920.0,
                }
            ]
        }
        ok_resp = api_handler.lambda_handler(
            {"rawPath": "/cities/search", "requestContext": {"http": {"method": "GET"}}, "queryStringParameters": {"q": "Beng"}},
            None,
        )
        assert ok_resp["statusCode"] == 200
        payload = json.loads(ok_resp["body"])
        assert len(payload["results"]) == 1
        assert payload["results"][0]["lat"] == 12.97194
        assert payload["results"][0]["lon"] == 77.59369


def test_explore_geocoding_404_when_city_not_found():
    with patch("shared.city_explore._http_get_json", return_value={"results": []}):
        resp = api_handler.lambda_handler(
            {"rawPath": "/explore", "requestContext": {"http": {"method": "GET"}}, "queryStringParameters": {"city": "AtlantisXYZ"}},
            None,
        )
    assert resp["statusCode"] == 404
    body = json.loads(resp["body"])
    assert "not found" in body["error"].lower()


def test_explore_openaq_uses_coordinates_radius_never_bbox_and_converts_co_ug_to_mg(monkeypatch):
    monkeypatch.setenv("OPENAQ_API_KEY", "test-primary-key")
    called_openaq_paths: list[str] = []

    def fake_openaq(path: str, primary_key: str, backup_key: str = "", timeout_s: float = 10.0):
        called_openaq_paths.append(path)
        if path.startswith("/locations?"):
            return (
                {
                    "results": [
                        {
                            "id": 9001,
                            "name": "BTM Layout - KSPCB",
                            "coordinates": {"latitude": 12.9166, "longitude": 77.6101},
                            "sensors": [
                                {"id": 101, "parameter": {"name": "pm25", "units": "µg/m³"}},
                                {"id": 102, "parameter": {"name": "co", "units": "ug/m3"}},
                            ],
                        }
                    ]
                },
                "primary",
            )
        return (
            {
                "results": [
                    {
                        "sensorsId": 101,
                        "value": 54.2,
                        "datetime": {"utc": "2026-12-19T12:15:00Z"},
                        "coordinates": {"latitude": 12.9166, "longitude": 77.6101},
                    },
                    {
                        "sensorsId": 102,
                        "value": 2000.0,
                        "datetime": {"utc": "2026-12-19T12:15:00Z"},
                        "coordinates": {"latitude": 12.9166, "longitude": 77.6101},
                    },
                ]
            },
            "primary",
        )

    def fake_http(url: str, headers=None, timeout_s=10.0):
        if "geocoding-api.open-meteo.com" in url:
            return {
                "results": [
                    {
                        "name": "Bengaluru",
                        "admin1": "Karnataka",
                        "country": "India",
                        "latitude": 12.97194,
                        "longitude": 77.59369,
                        "timezone": "Asia/Kolkata",
                    }
                ]
            }
        if "air-quality-api.open-meteo.com" in url:
            return _sample_cams_aq(co_ug=2000.0)
        return _sample_wx()

    ref_dt = datetime(2026, 12, 19, 12, 30, tzinfo=timezone.utc)
    with patch("shared.city_explore._openaq_get_with_failover", side_effect=fake_openaq), patch(
        "shared.city_explore._http_get_json", side_effect=fake_http
    ):
        res = city_explore.explore_city_point(city="Bengaluru", persona="elder", now_dt=ref_dt, use_cache=False)

    assert len(called_openaq_paths) == 2
    assert "coordinates=" in called_openaq_paths[0]
    assert "radius=25000" in called_openaq_paths[0]
    assert "bbox" not in called_openaq_paths[0]

    assert res["lookup_mode"] == "CITY_POINT_LOOKUP"
    assert res["amenities_status"] == "NO_CURATED_AMENITIES"
    assert "NO_CURATED_AMENITIES" in res["personas"]["elder"]["flags"]
    assert "NO_CURATED_AMENITIES" in res["personas"]["cricket"]["flags"]
    assert res["summary"]["co_mg_m3"] == 2.0
    assert res["summary"]["metric_basis"] == "HOURLY_PM25_PROXY"
    assert res["summary"]["metric_basis"] != "CPCB_NAQI_STATION_BASED"
    assert res["location"]["res4_role"] == "scale_illustration_only"
    assert len(res["stations"]) == 1


def test_explore_graceful_cams_fallback_when_openaq_fails_or_no_key(monkeypatch):
    monkeypatch.delenv("OPENAQ_API_KEY", raising=False)
    monkeypatch.delenv("OPENAQ_API_KEY_BACKUP", raising=False)

    def fake_http(url: str, headers=None, timeout_s=10.0):
        if "air-quality-api.open-meteo.com" in url:
            assert "us_aqi" not in url
            assert "european_aqi" not in url
            return _sample_cams_aq(co_ug=1500.0)
        return _sample_wx()

    ref_dt = datetime(2026, 12, 19, 12, 30, tzinfo=timezone.utc)
    with patch("shared.city_explore._http_get_json", side_effect=fake_http):
        res = city_explore.explore_city_point(
            lat=11.0168,
            lon=76.9558,
            label="Coimbatore",
            persona="cricket",
            now_dt=ref_dt,
            use_cache=False,
        )

    assert res["summary"]["openaq_status"] == "UNAVAILABLE_OR_NO_KEY"
    assert res["summary"]["data_source_type"] == "MODEL_ESTIMATE"
    assert res["summary"]["metric_basis"] == "CPCB_BREAKPOINT_MODEL_ESTIMATE"
    assert res["summary"]["metric_basis"] != "CPCB_NAQI_STATION_BASED"
    assert res["summary"]["co_mg_m3"] == 1.5
    assert res["amenities_status"] == "NO_CURATED_AMENITIES"
    assert res["stations"] == []
    assert len(res["windows"]) > 0
    assert res["best_window"] is not None
