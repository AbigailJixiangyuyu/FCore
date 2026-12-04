"""Shared, dataset-specific defaults for the web forms and omitted API fields."""

import json
from pathlib import Path
from typing import Any

QUERY_DEFAULTS = json.loads(
    (Path(__file__).resolve().parents[3] / "config/query-defaults.json").read_text(
        encoding="utf-8"
    )
)


def query_defaults(dataset_id: str | None, method: str | None) -> dict:
    if not isinstance(method, str):
        return {}
    profile = QUERY_DEFAULTS.get(dataset_id) if isinstance(dataset_id, str) else None
    if profile is None:
        if method in ("historical_core", "temporal_core"):
            return {}  # Use the schema's k=1 for uploaded graphs.
        profile = QUERY_DEFAULTS["synthetic-small"]
    return dict(profile.get(method, {}))


def apply_query_defaults(value: Any, method: str) -> Any:
    if not isinstance(value, dict):
        return value
    dataset_id = value.get("dataset_id")
    defaults = query_defaults(dataset_id, method)
    if method == "burst":
        # Omitted accounts continue to request the global bursting core.
        defaults.pop("account", None)
    if method in ("historical_core", "temporal_core"):
        # Resolve window defaults after selecting the effective time granularity.
        defaults.pop("start_snapshot_id", None)
        defaults.pop("end_snapshot_id", None)
    parameters = {**defaults, **value}
    account = parameters.get("account")
    if method in ("periodic", "durable", "burst", "future_core") and isinstance(account, str) and not account.strip():
        parameters["account"] = ""
    return parameters
