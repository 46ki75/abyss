//! Application wiring for the Abyss Rust HTTP API.

use axum::{Router, middleware};
use utoipa::OpenApi;
use utoipa_axum::router::OpenApiRouter;

pub mod anki;
pub mod bookmark;
mod collection;
pub mod english_phrase;
pub mod health;
mod json_render;
pub mod logging;
mod notion;

/// Build the production routes with the supplied repositories.
pub fn app(
    health: impl health::HealthRepository,
    bookmarks: impl bookmark::BookmarkRepository,
    phrases: impl english_phrase::EnglishPhraseRepository,
    anki: impl anki::AnkiRepository,
) -> Router {
    app_with_openapi(health, bookmarks, phrases, anki).0
}

#[derive(OpenApi)]
#[openapi(info(title = "Abyss Rust API"))]
struct ApiDoc;

/// Build the Axum router and its OpenAPI document from the same route definitions.
pub fn app_with_openapi(
    health: impl health::HealthRepository,
    bookmarks: impl bookmark::BookmarkRepository,
    phrases: impl english_phrase::EnglishPhraseRepository,
    anki: impl anki::AnkiRepository,
) -> (Router, utoipa::openapi::OpenApi) {
    let api = health::router(health)
        .merge(bookmark::router(bookmarks))
        .merge(english_phrase::router(phrases))
        .merge(anki::router(anki));
    OpenApiRouter::with_openapi(ApiDoc::openapi())
        .nest("/api/rust", api)
        .layer(middleware::from_fn(logging::log_request))
        .split_for_parts()
}
