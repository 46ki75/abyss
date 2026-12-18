use serde::Deserialize;
use serde_json::Value;

use super::{Bookmark, BookmarkRepository, BookmarkTag};
use crate::notion::{DataSource, NotionError, Page, PlainText};

#[cfg(test)]
mod tests;

/// Reads bookmark pages using Notion's data source API.
pub struct NotionBookmarkRepository(DataSource);

impl NotionBookmarkRepository {
    /// Bookmark reads require both `NOTION_TOKEN` and `NOTION_BOOKMARK_DATA_SOURCE_ID`.
    /// Missing configuration does not prevent the API from starting.
    pub fn from_env() -> Result<Self, reqwest::Error> {
        DataSource::from_env("NOTION_BOOKMARK_DATA_SOURCE_ID").map(Self)
    }
}

impl BookmarkRepository for NotionBookmarkRepository {
    type Error = NotionError;

    async fn list(&self) -> Result<Vec<Bookmark>, Self::Error> {
        self.0.query_all(into_bookmark).await
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Properties {
    name: Property,
    #[serde(rename = "URL")]
    url: Property,
    tag: Property,
    #[serde(rename = "NSFW")]
    nsfw: Property,
    favorite: Property,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Property {
    Title {
        title: Vec<PlainText>,
    },
    Url {
        url: Option<String>,
    },
    Select {
        select: Option<BookmarkTag>,
    },
    Checkbox {
        checkbox: bool,
    },
    #[serde(other)]
    Other,
}

fn into_bookmark(page: Page<Properties>) -> Result<Bookmark, NotionError> {
    let properties = page.properties;
    let (Property::Title { title }, Property::Url { url }) = (properties.name, properties.url)
    else {
        return Err(NotionError::InvalidResponse);
    };
    Ok(Bookmark {
        id: page.id,
        name: title.into_iter().map(|text| text.plain_text).collect(),
        url: url.unwrap_or_default(),
        favicon: page.icon.as_ref().and_then(page_icon),
        tag: match properties.tag {
            Property::Select { select } => select,
            _ => None,
        },
        nsfw: !matches!(properties.nsfw, Property::Checkbox { checkbox: false }),
        favorite: matches!(properties.favorite, Property::Checkbox { checkbox: true }),
        notion_url: page.url,
    })
}

fn page_icon(icon: &Value) -> Option<String> {
    let kind = icon["type"].as_str()?;
    let value = match kind {
        "emoji" => &icon["emoji"],
        "external" | "file" | "custom_emoji" => &icon[kind]["url"],
        "icon" => &icon["icon"]["name"],
        _ => return None,
    };
    value.as_str().map(str::to_owned)
}
