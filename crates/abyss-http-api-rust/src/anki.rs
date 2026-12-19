//! Notion-backed Anki cards with server-side scheduling.

use std::sync::Arc;

use axum::{
    http::{HeaderValue, header::CACHE_CONTROL},
    middleware,
    response::Response,
};
use utoipa_axum::{router::OpenApiRouter, routes};

mod controller;
mod repository;
mod scheduler;
mod spec;
mod use_case;

pub use repository::{
    AnkiRepository, Card, CardPage, Change, ListError, NotionAnkiRepository, Tag,
};
pub use scheduler::Schedule;

// JavaScript trim() treats the BOM as whitespace, but not U+0085.
fn trim_js(value: &str) -> &str {
    value.trim_matches(|c: char| c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace()))
}

pub(crate) fn router<R: AnkiRepository>(repository: R) -> OpenApiRouter {
    OpenApiRouter::default()
        .routes(routes!(controller::list_anki, controller::create_anki))
        .routes(routes!(controller::get_anki, controller::update_anki))
        .routes(routes!(controller::anki_blocks))
        .routes(routes!(controller::review_anki))
        .layer(middleware::map_response(async |mut response: Response| {
            response
                .headers_mut()
                .insert(CACHE_CONTROL, HeaderValue::from_static("private, no-store"));
            response
        }))
        .with_state(Arc::new(use_case::Anki { repository }))
}
