//! Application wiring for the Abyss Rust HTTP API.

use axum::{Router, middleware};

pub mod health;
pub mod logging;

/// Build the production routes with the supplied health repository.
pub fn app(repository: impl health::HealthRepository) -> Router {
    Router::new()
        .nest("/api/rust", health::router(repository))
        .layer(middleware::from_fn(logging::log_request))
}
