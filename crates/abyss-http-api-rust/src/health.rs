//! Service health and readiness.

use std::sync::Arc;

use axum::{Router, routing::get};

mod controller;
mod repository;
mod use_case;

pub use repository::{DefaultHealthRepository, HealthRepository};

pub(crate) fn router<R: HealthRepository>(repository: R) -> Router {
    let readiness = use_case::ReadinessUseCase { repository };
    Router::new()
        .route("/health", get(controller::health_handler))
        .route("/readyz", get(controller::readiness_handler::<R>))
        .with_state(Arc::new(readiness))
}
