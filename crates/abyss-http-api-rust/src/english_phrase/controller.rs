use std::sync::Arc;

use axum::{extract::State, response::IntoResponse};
use serde::Serialize;
use utoipa::ToSchema;

use super::{
    EnglishPhrase, EnglishPhraseRepository, spec::PhraseSpec, use_case::ListEnglishPhrasesUseCase,
};
use crate::collection::{ErrorResponse, INTERNAL_ERROR, private_list};

#[derive(Serialize, ToSchema)]
struct EnglishPhraseResponse {
    id: String,
    description: String,
    /// Plain text, preserving the original whitespace and punctuation.
    text: String,
    /// Audio URL, if present. Fetch the list again to refresh expiring Notion file URLs.
    #[schema(required = true, format = "uri")]
    tts: Option<String>,
    spec: PhraseSpec,
    /// Original Notion page URL.
    #[schema(format = "uri")]
    url: String,
}

impl From<EnglishPhrase> for EnglishPhraseResponse {
    fn from(phrase: EnglishPhrase) -> Self {
        let text = phrase
            .text
            .iter()
            .map(|item| item.plain_text.as_str())
            .collect();
        let spec = PhraseSpec::new(&phrase.id, &phrase.text_property_id, &phrase.text);
        Self {
            id: phrase.id,
            description: phrase.description,
            text,
            tts: phrase.tts,
            spec,
            url: phrase.url,
        }
    }
}

/// List all English phrases in source order.
#[utoipa::path(
    get, path = "/english-phrase", tag = "english-phrases",
    responses(
        (status = 200, description = "Complete English phrase collection", body = [EnglishPhraseResponse],
            headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 500, description = "English phrase source unavailable", body = ErrorResponse,
            headers(("Cache-Control" = String, description = "private, no-store")),
            example = json!(INTERNAL_ERROR))
    )
)]
pub(super) async fn list_english_phrases<R: EnglishPhraseRepository>(
    State(use_case): State<Arc<ListEnglishPhrasesUseCase<R>>>,
) -> impl IntoResponse {
    private_list(use_case.execute().await, EnglishPhraseResponse::from)
}
