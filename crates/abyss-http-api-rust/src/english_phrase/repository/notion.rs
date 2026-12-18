use reqwest::Url;
use serde::Deserialize;

use super::{EnglishPhrase, EnglishPhraseRepository, RichText};
use crate::notion::{DataSource, NotionError, Page, PlainText};

#[cfg(test)]
mod tests;

/// Reads English phrases using Notion's data source API.
pub struct NotionEnglishPhraseRepository(DataSource);

impl NotionEnglishPhraseRepository {
    /// Reads require `NOTION_TOKEN` and `NOTION_ENGLISH_PHRASE_DATA_SOURCE_ID`.
    /// Missing configuration does not prevent the API from starting.
    pub fn from_env() -> Result<Self, reqwest::Error> {
        DataSource::from_env("NOTION_ENGLISH_PHRASE_DATA_SOURCE_ID").map(Self)
    }
}

impl EnglishPhraseRepository for NotionEnglishPhraseRepository {
    type Error = NotionError;

    async fn list(&self) -> Result<Vec<EnglishPhrase>, Self::Error> {
        self.0.query_all(into_phrase).await
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Properties {
    title: Property,
    text: Property,
    #[serde(rename = "TTS")]
    tts: Option<Audio>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Property {
    Title {
        title: Vec<PlainText>,
    },
    RichText {
        id: String,
        rich_text: Vec<RichText>,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Audio {
    Url { url: Option<String> },
    Files { files: Vec<Attachment> },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Attachment {
    File {
        file: FileUrl,
    },
    External {
        external: FileUrl,
    },
    #[serde(other)]
    Other,
}

#[derive(Deserialize)]
struct FileUrl {
    url: String,
}

impl Audio {
    fn url(self) -> Option<String> {
        match self {
            Self::Url { url } => url,
            Self::Files { files } => files.into_iter().find_map(|file| match file {
                Attachment::File { file } => Some(file.url),
                Attachment::External { external } => Some(external.url),
                Attachment::Other => None,
            }),
        }
    }
}

fn into_phrase(page: Page<Properties>) -> Result<EnglishPhrase, NotionError> {
    let (Property::Title { title }, Property::RichText { id, rich_text }) =
        (page.properties.title, page.properties.text)
    else {
        return Err(NotionError::InvalidResponse);
    };
    let tts = page.properties.tts.and_then(Audio::url);
    if page.id.is_empty()
        || page.id == "root"
        || id.is_empty()
        || Url::parse(&page.url).is_err()
        || tts.as_deref().is_some_and(|url| Url::parse(url).is_err())
    {
        return Err(NotionError::InvalidResponse);
    }
    Ok(EnglishPhrase {
        id: page.id,
        description: title.into_iter().map(|item| item.plain_text).collect(),
        text_property_id: id,
        text: rich_text,
        tts,
        url: page.url,
    })
}
