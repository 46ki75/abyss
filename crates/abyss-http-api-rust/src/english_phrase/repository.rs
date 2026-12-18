mod notion;

pub use notion::NotionEnglishPhraseRepository;

use super::RichText;

/// Reads every English phrase in source order, or fails without partial results.
pub trait EnglishPhraseRepository: Send + Sync + 'static {
    /// Failure reported by the phrase source.
    type Error: std::error::Error + Send + Sync;

    /// Fetch the full collection.
    fn list(&self) -> impl Future<Output = Result<Vec<EnglishPhrase>, Self::Error>> + Send;
}

/// An English phrase and its source metadata.
#[derive(Clone)]
pub struct EnglishPhrase {
    /// Notion page ID.
    pub id: String,
    /// Plain text of the page title.
    pub description: String,
    /// Stable property ID used to address individual fragments in the surface.
    pub text_property_id: String,
    /// Ordered fragments of the phrase, including formatting.
    pub text: Vec<RichText>,
    /// Optional audio URL, which can expire for Notion-hosted files.
    pub tts: Option<String>,
    /// Original Notion page URL.
    pub url: String,
}
