use std::sync::Arc;

use axum::{
    Json,
    extract::State,
    http::{StatusCode, header},
    response::IntoResponse,
};
use serde::Serialize;
use serde_json::json;

use super::{
    repository::{Bookmark, BookmarkRepository},
    use_case::{ListBookmarksUseCase, ListBookmarksUseCaseOutput},
};

#[derive(Serialize)]
struct BookmarkResponse {
    id: String,
    name: String,
    url: String,
    favicon: Option<String>,
    tag: Option<TagResponse>,
    nsfw: bool,
    favorite: bool,
    notion_url: String,
}

#[derive(Serialize)]
struct TagResponse {
    id: String,
    name: String,
    color: &'static str,
}

impl From<Bookmark> for BookmarkResponse {
    fn from(bookmark: Bookmark) -> Self {
        Self {
            id: bookmark.id,
            name: bookmark.name,
            url: bookmark.url,
            favicon: bookmark.favicon,
            tag: bookmark.tag.map(|tag| TagResponse {
                id: tag.id,
                name: tag.name,
                // Preserve the original bookmark palette, including the shared gray/green value.
                color: match tag.color.as_str() {
                    "blue" => "#6987b8",
                    "brown" => "#a17c5b",
                    "gray" | "green" => "#59b57c",
                    "orange" => "#d48b70",
                    "pink" => "#c9699e",
                    "purple" => "#9771bd",
                    "red" => "#c56565",
                    "yellow" => "#cdb57b",
                    _ => "#868e9c",
                },
            }),
            nsfw: bookmark.nsfw,
            favorite: bookmark.favorite,
            notion_url: bookmark.notion_url,
        }
    }
}

pub(super) async fn list_bookmarks<R: BookmarkRepository>(
    State(use_case): State<Arc<ListBookmarksUseCase<R>>>,
) -> impl IntoResponse {
    let response = match use_case.execute().await {
        ListBookmarksUseCaseOutput::Available(bookmarks) => Json(
            bookmarks
                .into_iter()
                .map(BookmarkResponse::from)
                .collect::<Vec<_>>(),
        )
        .into_response(),
        ListBookmarksUseCaseOutput::Unavailable => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"error": "Internal Server Error"})),
        )
            .into_response(),
    };
    ([(header::CACHE_CONTROL, "private, no-store")], response)
}
