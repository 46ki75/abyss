use super::repository::{Bookmark, BookmarkRepository};

pub(super) struct ListBookmarksUseCase<R> {
    pub(super) repository: R,
}

impl<R: BookmarkRepository> ListBookmarksUseCase<R> {
    pub(super) async fn execute(&self) -> Option<Vec<Bookmark>> {
        self.repository.list().await.ok()
    }
}
