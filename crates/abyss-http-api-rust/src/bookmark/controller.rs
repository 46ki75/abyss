use std::sync::Arc;

use axum::{extract::State, response::IntoResponse};
use serde::Serialize;
use utoipa::ToSchema;

use super::{
    repository::{Bookmark, BookmarkRepository},
    use_case::ListBookmarksUseCase,
};
use crate::collection::{ErrorResponse, INTERNAL_ERROR, private_list};

#[derive(Serialize, ToSchema)]
struct BookmarkResponse {
    id: String,
    name: String,
    /// Saved URL, or an empty string if unset.
    url: String,
    /// Page icon URL, emoji, or icon name, if present.
    #[schema(required = true)]
    favicon: Option<String>,
    #[schema(required = true)]
    tag: Option<TagResponse>,
    nsfw: bool,
    favorite: bool,
    notion_url: String,
}

#[derive(Serialize, ToSchema)]
struct TagResponse {
    id: String,
    name: String,
    #[schema(pattern = "^#[0-9a-fA-F]{6}$")]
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

/// List all bookmarks in source order.
#[utoipa::path(
    get, path = "/bookmark", tag = "bookmarks",
    responses(
        (status = 200, description = "Complete bookmark collection", body = [BookmarkResponse],
            headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 500, description = "Bookmark source unavailable", body = ErrorResponse,
            headers(("Cache-Control" = String, description = "private, no-store")),
            example = json!(INTERNAL_ERROR))
    )
)]
pub(super) async fn list_bookmarks<R: BookmarkRepository>(
    State(use_case): State<Arc<ListBookmarksUseCase<R>>>,
) -> impl IntoResponse {
    private_list(use_case.execute().await, BookmarkResponse::from)
}
