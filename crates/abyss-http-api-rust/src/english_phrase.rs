//! Read-only English phrase collection.

use std::sync::Arc;

use utoipa_axum::{router::OpenApiRouter, routes};

mod controller;
mod repository;
mod rich_text;
mod use_case;

pub use repository::{EnglishPhrase, EnglishPhraseRepository, NotionEnglishPhraseRepository};
pub use rich_text::RichText;

pub(crate) fn router<R: EnglishPhraseRepository>(repository: R) -> OpenApiRouter {
    let list = use_case::ListEnglishPhrasesUseCase { repository };
    OpenApiRouter::default()
        .routes(routes!(controller::list_english_phrases))
        .with_state(Arc::new(list))
}
