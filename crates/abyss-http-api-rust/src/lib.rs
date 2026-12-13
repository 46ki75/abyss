//! Application wiring for the Abyss Rust HTTP API.

use axum::{Router, middleware};

pub mod bookmark;
pub mod health;
pub mod logging;

/// Build the production routes with the supplied repositories.
pub fn app(
    health: impl health::HealthRepository,
    bookmarks: impl bookmark::BookmarkRepository,
) -> Router {
    let api = health::router(health).merge(bookmark::router(bookmarks));
    Router::new()
        .nest("/api/rust", api)
        .layer(middleware::from_fn(logging::log_request))
}
