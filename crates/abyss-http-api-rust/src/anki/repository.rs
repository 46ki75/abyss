mod notion;

use nia::BlockTree;
use uuid::Uuid;

use super::Schedule;
pub use crate::collection::Tag;
pub use notion::NotionAnkiRepository;

/// Metadata for a card belonging to the configured collection.
pub struct Card {
    /// Notion page ID.
    pub page_id: Uuid,
    /// Trimmed page title, if present.
    pub title: Option<String>,
    /// Trimmed description, if present.
    pub description: Option<String>,
    /// Current review state.
    pub schedule: Schedule,
    /// Creation timestamp supplied by Notion.
    pub created_at: String,
    /// Last edit timestamp supplied by Notion.
    pub updated_at: String,
    /// Categories in source order.
    pub tags: Vec<Tag>,
    /// Notion editor URL.
    pub url: String,
    /// Manual flag, independent of the due date.
    pub is_review_required: bool,
    /// Whether the card is in Notion Trash.
    pub in_trash: bool,
}

/// A page of the queue, ordered by next review time.
pub struct CardPage {
    /// Cards on this page.
    pub items: Vec<Card>,
    /// Opaque continuation, absent on the final page.
    pub next_cursor: Option<String>,
}

/// A capped queue must not be mistaken for a complete collection.
#[derive(Debug, thiserror::Error)]
pub enum ListError<E> {
    /// Pagination cannot reach all cards, even if the current page has a cursor.
    #[error("incomplete queue")]
    Incomplete,
    /// Failed to read the current page.
    #[error(transparent)]
    Source(E),
}

/// A partial change to a verified card. Reviews never overwrite manual flags.
pub enum Change {
    /// Record a grade by replacing the three scheduling properties together.
    Review(Schedule),
    /// Set only explicitly requested flags.
    Flags {
        /// Mark or unmark the card for manual review.
        is_review_required: Option<bool>,
        /// Move the card to Notion Trash or restore it.
        in_trash: Option<bool>,
    },
}

/// All reads and writes are scoped to one Anki data source.
pub trait AnkiRepository: Send + Sync + 'static {
    /// Failure accessing the collection.
    type Error: std::error::Error + Send + Sync;

    /// Safe queue failure category and optional upstream HTTP status for request logs.
    fn list_failure(_error: &Self::Error) -> (&'static str, Option<u16>) {
        ("anki.source", None)
    }

    /// Read one page in ascending due order.
    fn list(
        &self,
        size: u8,
        cursor: Option<&str>,
    ) -> impl Future<Output = Result<CardPage, ListError<Self::Error>>> + Send;
    /// Return no card for missing pages and pages outside the collection.
    fn get(&self, id: Uuid) -> impl Future<Output = Result<Option<Card>, Self::Error>> + Send;
    /// Fetch all content for a card returned by `get`.
    fn blocks(&self, card: &Card) -> impl Future<Output = Result<BlockTree, Self::Error>> + Send;
    /// Insert a new card with the three-section template.
    fn create(
        &self,
        title: &str,
        schedule: Schedule,
    ) -> impl Future<Output = Result<Card, Self::Error>> + Send;
    /// Persist a change to a card returned by `get`, returning the saved metadata.
    fn update(
        &self,
        card: &Card,
        change: Change,
    ) -> impl Future<Output = Result<Card, Self::Error>> + Send;
}
