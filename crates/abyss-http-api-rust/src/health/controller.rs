use std::sync::Arc;

use axum::{Json, extract::State, http::StatusCode, response::IntoResponse};
use serde::Serialize;
use utoipa::ToSchema;

use super::{
    repository::HealthRepository,
    use_case::{ReadinessUseCase, ReadinessUseCaseOutput},
};

#[derive(Serialize, ToSchema)]
pub(super) struct HealthResponse {
    service: &'static str,
    status: &'static str,
}

const HEALTHY: HealthResponse = HealthResponse {
    service: "rust",
    status: "ok",
};

/// Check that the service is running without checking dependencies.
#[utoipa::path(
    get, path = "/health", tag = "health", operation_id = "get_health",
    responses(
        (status = 200, description = "Service is running", body = HealthResponse,
            example = json!(HEALTHY))
    )
)]
pub(super) async fn health_handler() -> Json<HealthResponse> {
    Json(HEALTHY)
}

#[derive(Serialize, ToSchema)]
struct ReadinessResponse {
    service: &'static str,
    status: &'static str,
}

const READY: ReadinessResponse = ReadinessResponse {
    service: "rust",
    status: "ready",
};
const NOT_READY: ReadinessResponse = ReadinessResponse {
    service: "rust",
    status: "not_ready",
};

/// Check whether the service can accept traffic.
#[utoipa::path(
    get, path = "/readyz", tag = "health", operation_id = "get_readiness",
    responses(
        (status = 200, description = "Ready", body = ReadinessResponse, example = json!(READY)),
        (status = 503, description = "Not ready", body = ReadinessResponse, example = json!(NOT_READY))
    )
)]
pub(super) async fn readiness_handler<R: HealthRepository>(
    State(use_case): State<Arc<ReadinessUseCase<R>>>,
) -> impl IntoResponse {
    match use_case.execute().await {
        ReadinessUseCaseOutput::Ready => (StatusCode::OK, Json(READY)),
        ReadinessUseCaseOutput::NotReady => (StatusCode::SERVICE_UNAVAILABLE, Json(NOT_READY)),
    }
}
