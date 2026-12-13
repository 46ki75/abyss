//! Read-only bookmark collection.

use std::sync::Arc;

use axum::{Router, routing::get};

mod controller;
mod repository;
mod use_case;

pub use repository::{Bookmark, BookmarkRepository, BookmarkTag, NotionBookmarkRepository};

pub(crate) fn router<R: BookmarkRepository>(repository: R) -> Router {
    let list = use_case::ListBookmarksUseCase { repository };
    Router::new()
        .route("/bookmark", get(controller::list_bookmarks::<R>))
        .with_state(Arc::new(list))
}
