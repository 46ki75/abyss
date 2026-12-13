//! Read-only bookmark collection.

use std::sync::Arc;

use utoipa_axum::{router::OpenApiRouter, routes};

mod controller;
mod repository;
mod use_case;

pub use repository::{Bookmark, BookmarkRepository, BookmarkTag, NotionBookmarkRepository};

pub(crate) fn router<R: BookmarkRepository>(repository: R) -> OpenApiRouter {
    let list = use_case::ListBookmarksUseCase { repository };
    OpenApiRouter::default()
        .routes(routes!(controller::list_bookmarks))
        .with_state(Arc::new(list))
}
