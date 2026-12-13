//! Application wiring for the Abyss Rust HTTP API.

use axum::{Router, middleware};
use utoipa::OpenApi;
use utoipa_axum::router::OpenApiRouter;

pub mod bookmark;
pub mod health;
pub mod logging;

/// Build the production routes with the supplied repositories.
pub fn app(
    health: impl health::HealthRepository,
    bookmarks: impl bookmark::BookmarkRepository,
) -> Router {
    app_with_openapi(health, bookmarks).0
}

#[derive(OpenApi)]
#[openapi(info(title = "Abyss Rust API"))]
struct ApiDoc;

/// Build the Axum router and its OpenAPI document from the same route definitions.
pub fn app_with_openapi(
    health: impl health::HealthRepository,
    bookmarks: impl bookmark::BookmarkRepository,
) -> (Router, utoipa::openapi::OpenApi) {
    let api = health::router(health).merge(bookmark::router(bookmarks));
    OpenApiRouter::with_openapi(ApiDoc::openapi())
        .nest("/api/rust", api)
        .layer(middleware::from_fn(logging::log_request))
        .split_for_parts()
}
