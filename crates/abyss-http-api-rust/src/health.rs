//! Service health and readiness.

use std::sync::Arc;

use utoipa_axum::{router::OpenApiRouter, routes};

mod controller;
mod repository;
mod use_case;

pub use repository::{DefaultHealthRepository, HealthRepository};

pub(crate) fn router<R: HealthRepository>(repository: R) -> OpenApiRouter {
    let readiness = use_case::ReadinessUseCase { repository };
    OpenApiRouter::default()
        .routes(routes!(controller::health_handler))
        .routes(routes!(controller::readiness_handler))
        .with_state(Arc::new(readiness))
}
