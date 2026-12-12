//! Application wiring for the Abyss Rust HTTP API.

use axum::Router;

pub mod health;

/// Build the production routes with the supplied health repository.
pub fn app(repository: impl health::HealthRepository) -> Router {
    Router::new().nest("/api/rust", health::router(repository))
}
