"""Validated dataset and response metadata for a single analysis request."""

from time import perf_counter
from uuid import uuid4

from fastapi import HTTPException

from app.core.query_defaults import QUERY_DEFAULTS
from app.repositories.datasets import DatasetRepository
from app.repositories.granularity import view_repository
from app.schemas.analysis import AnalysisContext, AnalysisResult, FutureCommunityQuery, PatternContext, SnapshotQuery, Structure
from app.schemas.system import snapshot_granularity


class AnalysisScope:
    def __init__(self, repository: DatasetRepository, context: AnalysisContext):
        if context.granularity != "original":
            repository = view_repository(repository, context.dataset_id, context.granularity)
        self.repository = repository
        self.context = context
        cutoff_was_supplied = "observed_until" in context.model_fields_set
        _, self.manifest = repository.locate(context.dataset_id)
        context.granularity = snapshot_granularity(self.manifest.snapshot_minutes)
        if cutoff_was_supplied and context.observed_until != self.manifest.observed_until:
            raise HTTPException(422, f"The observation cutoff is {self.manifest.observed_until}.")
        account = getattr(context, "account", None)
        if (account and isinstance(context, (PatternContext, FutureCommunityQuery))
                and context.dataset_id in QUERY_DEFAULTS and not self.manifest.has_demo_updates):
            context.account = account.strip()
        if not cutoff_was_supplied:
            context.observed_until = self.manifest.observed_until
            if isinstance(context, SnapshotQuery) and "snapshot_id" not in context.model_fields_set:
                context.snapshot_id = self.manifest.observed_until
        self.started_at = perf_counter()

    def matches_evidence(self, evidence: AnalysisContext | Structure) -> bool:
        grain = evidence.granularity
        manifest = self.manifest
        same_view = grain in (None, self.context.granularity, manifest.granularity)
        same_cutoff = ("observed_until" not in evidence.model_fields_set
                       or evidence.observed_until == manifest.observed_until)
        return evidence.dataset_id == manifest.dataset_id and same_view and same_cutoff

    def metadata(self, result_kind: str, method: str) -> dict:
        return AnalysisResult(
            dataset_id=self.context.dataset_id,
            granularity=self.context.granularity,
            observed_until=self.context.observed_until,
            request_id=uuid4().hex,
            result_kind=result_kind,
            method=method,
            elapsed_ms=round((perf_counter() - self.started_at) * 1000, 2),
        ).model_dump()
