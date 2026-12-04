from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from starlette.concurrency import run_in_threadpool

from algorithms.link_prediction.data import MAX_FORECAST_HORIZON
from app.repositories.granularity import view_repository
from app.schemas.system import Granularity, snapshot_granularity
from app.services.snapshot_updates import request_repository
from app.schemas.analysis import (
    AffinityQuery,
    AffinityResponse,
    AggregateResponse,
    AnalysisContext,
    AnomaliesResponse,
    AnomalyQuery,
    DensityQuery,
    EvidenceQuery,
    EvidenceResponse,
    FutureCommunityQuery,
    FutureCommunityResponse,
    LinkPredictionModelsResponse,
    LinkPredictionQuery,
    LinkPredictionResponse,
    LocalCoreQuery,
    LocalCoreResponse,
    MaxCoreQuery,
    PatternQuery,
    PatternsResponse,
    SnapshotResponse,
    StructuresResponse,
)
from app.schemas.reports import ReportFollowUpRequest, ReportRequest
from app.services.anomalies import score_accounts
from app.services.context import AnalysisScope
from app.services.evidence import evidence_series
from app.services.future_community import forecast_community
from app.services.graphs import aggregate as aggregate_graph
from app.services.graphs import current_window_coreness, observed_aggregate
from app.services.graphs import snapshot as snapshot_graph
from app.services.legacy_affinity import interaction_shares
from app.services.link_prediction import model_catalog, predict_selected_links
from app.services.patterns import find_patterns
from app.services.queries import query_structures
from app.services.reports.evidence import verify_evidence

router = APIRouter(tags=["analysis"])


def analysis_scope(request: Request, context: AnalysisContext) -> AnalysisScope:
    return AnalysisScope(request_repository(request), context)


def graph_scope(request: Request, dataset_id: str, granularity: Granularity | None, cutoff: str | None):
    fields = {"observed_until": cutoff} if cutoff is not None else {}
    return analysis_scope(request, AnalysisContext(dataset_id=dataset_id, granularity=granularity, **fields))


@router.get("/datasets/{dataset_id}/snapshots")
def snapshot_catalog(dataset_id: str, request: Request, granularity: Granularity | None = None) -> dict:
    repository = view_repository(request_repository(request), dataset_id, granularity)
    _, manifest = repository.locate(dataset_id)
    return {**manifest.model_dump(), "granularity": snapshot_granularity(manifest.snapshot_minutes)}


@router.get(
    "/datasets/{dataset_id}/snapshots/{snapshot_id}", response_model=SnapshotResponse
)
def snapshot(
    dataset_id: str,
    snapshot_id: str,
    request: Request,
    granularity: Granularity | None = None,
    observed_until: str | None = None,
) -> dict:
    return snapshot_graph(graph_scope(request, dataset_id, granularity, observed_until), snapshot_id)


@router.get("/datasets/{dataset_id}/aggregate", response_model=AggregateResponse)
def aggregate(
    dataset_id: str,
    start_snapshot_id: str,
    end_snapshot_id: str,
    request: Request,
    granularity: Granularity | None = None,
    observed_until: str | None = None,
) -> dict:
    return aggregate_graph(
        graph_scope(request, dataset_id, granularity, observed_until), start_snapshot_id, end_snapshot_id
    )


@router.get("/datasets/{dataset_id}/observed-aggregate", response_model=AggregateResponse)
def dataset_overview(
    dataset_id: str, request: Request, granularity: Granularity | None = None, observed_until: str | None = None
) -> dict:
    return observed_aggregate(graph_scope(request, dataset_id, granularity, observed_until))


@router.get("/datasets/{dataset_id}/window-coreness")
def window_coreness(
    dataset_id: str,
    start_snapshot_id: str,
    request: Request,
    granularity: Granularity | None = None,
    observed_until: str | None = None,
) -> dict:
    return current_window_coreness(
        graph_scope(request, dataset_id, granularity, observed_until), start_snapshot_id
    )


@router.post("/queries/local-core", response_model=LocalCoreResponse)
def query_local(body: LocalCoreQuery, request: Request) -> dict:
    return query_structures(analysis_scope(request, body), body, request.app.state.parallel_core)


@router.post("/queries/max-core", response_model=StructuresResponse)
def query_maximum(body: MaxCoreQuery, request: Request) -> dict:
    return query_structures(analysis_scope(request, body), body, request.app.state.parallel_core)


@router.post("/queries/density", response_model=StructuresResponse)
def query_density(body: DensityQuery, request: Request) -> dict:
    return query_structures(analysis_scope(request, body), body, request.app.state.parallel_core)


@router.post("/patterns/mine", response_model=PatternsResponse)
def mine_patterns(body: PatternQuery, request: Request) -> dict:
    return find_patterns(analysis_scope(request, body), body)


@router.post("/anomalies/discover", response_model=AnomaliesResponse)
def discover(body: AnomalyQuery, request: Request) -> dict:
    return score_accounts(analysis_scope(request, body), body, request.app.state.settings.models_dir)


@router.post("/evidence/series", response_model=EvidenceResponse)
def evidence(body: EvidenceQuery, request: Request) -> dict:
    return evidence_series(analysis_scope(request, body), body, request.app.state.parallel_core)


@asynccontextmanager
async def _open_report_stream(
    body: ReportRequest, request: Request, response: Response,
) -> AsyncIterator[AsyncIterator[dict]]:
    state = request.app.state
    scope = await run_in_threadpool(analysis_scope, request, body)
    state.report_client.check_ready()
    facts = await run_in_threadpool(
        verify_evidence, scope, body, state.parallel_core, state.settings.models_dir,
    )
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Accel-Buffering"] = "no"
    follow_up = body if isinstance(body, ReportFollowUpRequest) else None
    async with state.report_client.stream(facts, initial_prompt=body.initial_prompt, follow_up=follow_up) as events:
        yield events


async def _report_stream(
    body: ReportRequest, request: Request, response: Response,
) -> AsyncIterator[AsyncIterator[dict]]:
    async with _open_report_stream(body, request, response) as events:
        yield events


async def _follow_up_stream(
    body: ReportFollowUpRequest, request: Request, response: Response,
) -> AsyncIterator[AsyncIterator[dict]]:
    async with _open_report_stream(body, request, response) as events:
        yield events


@router.post("/reports/generate")
async def generate_report(
    events: Annotated[AsyncIterator[dict], Depends(_report_stream)],
) -> AsyncIterator[dict]:
    async for event in events:
        yield event


@router.post("/reports/follow-up")
async def follow_up_report(
    events: Annotated[AsyncIterator[dict], Depends(_follow_up_stream)],
) -> AsyncIterator[dict]:
    async for event in events:
        yield event


@router.get("/datasets/{dataset_id}/link-prediction/models", response_model=LinkPredictionModelsResponse)
def prediction_models(
    dataset_id: str,
    request: Request,
    granularity: Granularity | None = None,
    observed_until: str | None = None,
    horizon: int = Query(default=1, ge=1, le=MAX_FORECAST_HORIZON),
) -> dict:
    scope = graph_scope(request, dataset_id, granularity, observed_until)
    return model_catalog(scope, request.app.state.settings.models_dir, horizon=horizon)


@router.post("/link-prediction/predict", response_model=LinkPredictionResponse)
def predict_links(body: LinkPredictionQuery, request: Request) -> dict:
    return predict_selected_links(
        analysis_scope(request, body), body, request.app.state.settings.models_dir,
        request.app.state.parallel_core,
    )


@router.post("/link-prediction/community", response_model=FutureCommunityResponse)
def predict_community(body: FutureCommunityQuery, request: Request) -> dict:
    return forecast_community(
        analysis_scope(request, body), body, request.app.state.settings.models_dir
    )


@router.post("/affinity/predict", response_model=AffinityResponse, deprecated=True)
def predict(body: AffinityQuery, request: Request) -> dict:
    return interaction_shares(analysis_scope(request, body), body, request.app.state.parallel_core)


@router.post("/affinity/observed", response_model=AffinityResponse, deprecated=True)
def observed(body: AffinityQuery, request: Request) -> dict:
    return interaction_shares(
        analysis_scope(request, body), body, request.app.state.parallel_core, reveal=True
    )
