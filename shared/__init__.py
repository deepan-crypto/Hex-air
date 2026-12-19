"""Pure Python HexAir domain library shared across Lambda services and pytest."""

from shared.confidence_ranker import (
    assess_ground_confidence,
    compute_cams_grid_bounds,
    haversine_km,
    index_ground_h3,
    rank_candidates,
)
from shared.cpcb_naqi import (
    CPCB_BREAKPOINTS,
    SEVERE_UPPER_EXTRAPOLATION,
    compute_naqi,
    compute_sub_index,
    exposure_band_from_aqi,
)
from shared.models import (
    ConfidenceTier,
    DataSourceType,
    ExposureBand,
    Ground,
    MetricBasis,
    ModifierFlag,
    Persona,
    QuarantineReason,
    RejectionCode,
    Verdict,
)
from shared.persona_rules import evaluate_persona_verdict, scan_24h_windows
from shared.schema_validator import compute_event_id, validate_observation
from shared.sources import (
    fetch_open_meteo_air_quality,
    fetch_open_meteo_weather,
    fetch_openaq_delhi,
    generate_fault_batch,
)

__all__ = [
    "CPCB_BREAKPOINTS",
    "ConfidenceTier",
    "DataSourceType",
    "ExposureBand",
    "Ground",
    "MetricBasis",
    "ModifierFlag",
    "Persona",
    "QuarantineReason",
    "RejectionCode",
    "SEVERE_UPPER_EXTRAPOLATION",
    "Verdict",
    "assess_ground_confidence",
    "compute_cams_grid_bounds",
    "compute_event_id",
    "compute_naqi",
    "compute_sub_index",
    "evaluate_persona_verdict",
    "exposure_band_from_aqi",
    "fetch_open_meteo_air_quality",
    "fetch_open_meteo_weather",
    "fetch_openaq_delhi",
    "generate_fault_batch",
    "haversine_km",
    "index_ground_h3",
    "rank_candidates",
    "scan_24h_windows",
    "validate_observation",
]
