//! Export the Rust API contract without configuring or contacting Notion.

use std::{convert::Infallible, fs, path::Path};

use abyss_http_api_rust::{
    anki::NotionAnkiRepository,
    app_with_openapi,
    bookmark::{Bookmark, BookmarkRepository},
    english_phrase::{EnglishPhrase, EnglishPhraseRepository},
    health::DefaultHealthRepository,
};

struct Offline;

impl BookmarkRepository for Offline {
    type Error = Infallible;

    async fn list(&self) -> Result<Vec<Bookmark>, Self::Error> {
        unreachable!("generating OpenAPI must not execute handlers")
    }
}

impl EnglishPhraseRepository for Offline {
    type Error = Infallible;

    async fn list(&self) -> Result<Vec<EnglishPhrase>, Self::Error> {
        unreachable!("generating OpenAPI must not execute handlers")
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let (_, spec) = app_with_openapi(
        DefaultHealthRepository,
        Offline,
        Offline,
        NotionAnkiRepository::new(None, None)?,
    );
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("openapi.json");
    fs::write(path, format!("{}\n", spec.to_pretty_json()?))?;
    Ok(())
}
