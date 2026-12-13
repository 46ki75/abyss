use super::repository::{Bookmark, BookmarkRepository};

pub(super) struct ListBookmarksUseCase<R> {
    pub(super) repository: R,
}

pub(super) enum ListBookmarksUseCaseOutput {
    Available(Vec<Bookmark>),
    Unavailable,
}

impl<R: BookmarkRepository> ListBookmarksUseCase<R> {
    pub(super) async fn execute(&self) -> ListBookmarksUseCaseOutput {
        match self.repository.list().await {
            Ok(bookmarks) => ListBookmarksUseCaseOutput::Available(bookmarks),
            Err(_) => ListBookmarksUseCaseOutput::Unavailable,
        }
    }
}
