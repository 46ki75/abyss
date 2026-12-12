use std::sync::Arc;

use axum::{Json, extract::State, http::StatusCode, response::IntoResponse};
use serde::Serialize;
use serde_json::{Value, json};

use super::{
    repository::HealthRepository,
    use_case::{ReadinessUseCase, ReadinessUseCaseOutput},
};

pub(super) async fn health_handler() -> Json<Value> {
    Json(json!({ "service": "rust", "status": "ok" }))
}

#[derive(Serialize)]
struct ReadinessResponse {
    service: &'static str,
    status: &'static str,
}

pub(super) async fn readiness_handler<R: HealthRepository>(
    State(use_case): State<Arc<ReadinessUseCase<R>>>,
) -> impl IntoResponse {
    let (code, status) = match use_case.execute().await {
        ReadinessUseCaseOutput::Ready => (StatusCode::OK, "ready"),
        ReadinessUseCaseOutput::NotReady => (StatusCode::SERVICE_UNAVAILABLE, "not_ready"),
    };
    (
        code,
        Json(ReadinessResponse {
            service: "rust",
            status,
        }),
    )
}
