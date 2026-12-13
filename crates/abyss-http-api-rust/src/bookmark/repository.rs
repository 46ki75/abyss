mod notion;

pub use notion::NotionBookmarkRepository;

/// Reads the complete collection in source order, or fails without partial results.
pub trait BookmarkRepository: Send + Sync + 'static {
    /// Failure reported by the bookmark source.
    type Error: std::error::Error + Send + Sync;

    /// Fetch all pages of bookmarks.
    fn list(&self) -> impl Future<Output = Result<Vec<Bookmark>, Self::Error>> + Send;
}

/// A saved link and its source metadata.
#[derive(Clone)]
pub struct Bookmark {
    /// Notion page ID.
    pub id: String,
    /// Plain text title.
    pub name: String,
    /// Saved URL, or an empty string if unset.
    pub url: String,
    /// Page icon URL, emoji, or icon name.
    pub favicon: Option<String>,
    /// Selected category, if any.
    pub tag: Option<BookmarkTag>,
    /// Whether the link is marked as unsafe for work.
    pub nsfw: bool,
    /// Whether the link is a favorite.
    pub favorite: bool,
    /// URL of the source page in Notion.
    pub notion_url: String,
}

/// A bookmark category in the source collection.
#[derive(Clone, serde::Deserialize)]
pub struct BookmarkTag {
    /// Select option ID.
    pub id: String,
    /// Category label.
    pub name: String,
    /// Notion color name.
    pub color: String,
}
