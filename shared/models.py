"""Domain enums, constants, and typed structures for HexAir."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum
from typing import Any


class DataSourceType(str, Enum):
    LIVE = "LIVE"
    MODEL_ESTIMATE = "MODEL_ESTIMATE"
    SIMULATED_CURATED = "SIMULATED_CURATED"
    FAULT_INJECTION = "FAULT_INJECTION"


class MetricBasis(str, Enum):
    CPCB_NAQI_STATION_BASED = "CPCB_NAQI_STATION_BASED"
    CPCB_BREAKPOINT_MODEL_ESTIMATE = "CPCB_BREAKPOINT_MODEL_ESTIMATE"
    HOURLY_PM25_PROXY = "HOURLY_PM25_PROXY"
    INSUFFICIENT_FOR_NAQI = "INSUFFICIENT_FOR_NAQI"


class ConfidenceTier(str, Enum):
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class ExposureBand(str, Enum):
    GOOD = "GOOD"
    SATISFACTORY = "SATISFACTORY"
    MODERATE = "MODERATE"
    POOR = "POOR"
    VERY_POOR = "VERY_POOR"
    SEVERE = "SEVERE"


class Persona(str, Enum):
    ELDER = "elder"
    CRICKET = "cricket"


class Verdict(str, Enum):
    LOWER_EXPOSURE_WINDOW = "LOWER_EXPOSURE_WINDOW"
    SHORT_LOW_EXERTION = "SHORT_LOW_EXERTION"
    SHIFT_TIME_OR_GROUND = "SHIFT_TIME_OR_GROUND"
    AVOID_OUTDOOR_STRESS = "AVOID_OUTDOOR_STRESS"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class QuarantineReason(str, Enum):
    MISSING_EVENT_TS = "MISSING_EVENT_TS"
    MISSING_COORDS = "MISSING_COORDS"
    OUT_OF_RANGE_COORDS = "OUT_OF_RANGE_COORDS"
    NEGATIVE_CONCENTRATION = "NEGATIVE_CONCENTRATION"
    BAD_UNIT_FORMAT = "BAD_UNIT_FORMAT"
    UNSUPPORTED_AQI_SCALE = "UNSUPPORTED_AQI_SCALE"
    UNKNOWN_STATION = "UNKNOWN_STATION"


class RejectionCode(str, Enum):
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"
    EXCEEDS_MAX_KM = "EXCEEDS_MAX_KM"
    NO_ELDER_SEATING = "NO_ELDER_SEATING"
    UNEVEN_SURFACE = "UNEVEN_SURFACE"
    NO_PITCH = "NO_PITCH"
    NO_LIGHTING = "NO_LIGHTING"
    NOT_BETTER_BY_MARGIN = "NOT_BETTER_BY_MARGIN"
    LOW_CONFIDENCE_CANDIDATE = "LOW_CONFIDENCE_CANDIDATE"
    LOW_CONFIDENCE_FALLBACK = "LOW_CONFIDENCE_FALLBACK"


class ModifierFlag(str, Enum):
    WHO_4X_GAP = "WHO_4X_GAP"
    LOW_VISIBILITY_FOG = "LOW_VISIBILITY_FOG"
    LOW_WIND_STAGNATION = "LOW_WIND_STAGNATION"
    RISING_3H_TREND = "RISING_3H_TREND"
    NO_SEATING_OR_UNEVEN = "NO_SEATING_OR_UNEVEN"
    NO_PITCH_OR_LIGHTS = "NO_PITCH_OR_LIGHTS"
    STALE_STATION_FALLBACK = "STALE_STATION_FALLBACK"
    CAMS_MODEL_GRID_45KM = "CAMS_MODEL_GRID_45KM"


WHO_24H_PM25_GUIDELINE = 15.0
CPCB_SATISFACTORY_PM25_CAP = 60.0
LATE_ARRIVAL_THRESHOLD_MIN = 120.0
MAX_OBSERVATION_AGE_HR = 24.0

DEFAULT_MAX_KM: dict[str, float] = {
    Persona.ELDER.value: 3.0,
    Persona.CRICKET.value: 10.0,
}

EXPOSURE_BAND_ORDER: dict[str, int] = {
    ExposureBand.GOOD.value: 0,
    ExposureBand.SATISFACTORY.value: 1,
    ExposureBand.MODERATE.value: 2,
    ExposureBand.POOR.value: 3,
    ExposureBand.VERY_POOR.value: 4,
    ExposureBand.SEVERE.value: 5,
}

CONFIDENCE_TIER_ORDER: dict[str, int] = {
    ConfidenceTier.HIGH.value: 0,
    ConfidenceTier.MEDIUM.value: 1,
    ConfidenceTier.LOW.value: 2,
    ConfidenceTier.INSUFFICIENT_DATA.value: 3,
}

SOURCE_TIER_WEIGHTS: dict[str, float] = {
    DataSourceType.LIVE.value: 1.0,
    DataSourceType.MODEL_ESTIMATE.value: 0.45,
}

SUPPORTED_POLLUTANTS = ("pm25", "pm10", "no2", "so2", "co", "o3", "nh3", "pb")
POLLUTANTS_24H = ("pm25", "pm10", "no2", "so2", "nh3", "pb")
POLLUTANTS_8H = ("co", "o3")


@dataclass
class Ground:
    ground_id: str
    name: str
    lat: float
    lon: float
    seating: bool
    flat_path: bool
    shade: bool
    road_buffer_m: int
    has_pitch: bool
    lighting: bool
    provenance: str = DataSourceType.SIMULATED_CURATED.value
    extra: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        base = asdict(self)
        extra = base.pop("extra", {})
        base.update(extra)
        return base
