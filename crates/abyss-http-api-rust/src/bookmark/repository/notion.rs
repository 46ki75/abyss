use std::{collections::HashSet, env, time::Duration};

use reqwest::{Client, StatusCode, header::RETRY_AFTER, redirect::Policy};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};

use super::{Bookmark, BookmarkRepository, BookmarkTag};

#[cfg(test)]
mod tests;

/// Reads bookmark pages using Notion's data source API.
pub struct NotionBookmarkRepository {
    client: Client,
    api: String,
    token: Option<String>,
    data_source_id: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum NotionError {
    #[error("Notion token is missing")]
    MissingToken,
    #[error("Expected exactly one Bookmark data source")]
    DataSource,
    #[error("Notion request failed")]
    Request(#[from] reqwest::Error),
    #[error("Unexpected Notion response")]
    InvalidResponse,
}

impl NotionBookmarkRepository {
    /// Use `NOTION_TOKEN` and, optionally, `NOTION_BOOKMARK_DATA_SOURCE_ID`.
    /// An unconfigured Notion connection does not prevent the API from starting.
    pub fn from_env() -> Result<Self, reqwest::Error> {
        Self::new(
            "https://api.notion.com/v1".into(),
            env::var("NOTION_TOKEN").ok(),
            env::var("NOTION_BOOKMARK_DATA_SOURCE_ID").ok(),
        )
    }

    fn new(
        api: String,
        token: Option<String>,
        data_source_id: Option<String>,
    ) -> Result<Self, reqwest::Error> {
        let client = Client::builder()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(8))
            .build()?;
        Ok(Self {
            client,
            api,
            token,
            data_source_id,
        })
    }

    async fn post<T: DeserializeOwned>(&self, path: &str, body: &Value) -> Result<T, NotionError> {
        let token = self
            .token
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or(NotionError::MissingToken)?;
        let send = || {
            self.client
                .post(format!("{}{path}", self.api))
                .bearer_auth(token)
                .header("Notion-Version", "2026-03-11")
                .json(body)
                .send()
        };
        let mut response = send().await?;
        if response.status() == StatusCode::TOO_MANY_REQUESTS {
            let seconds = response
                .headers()
                .get(RETRY_AFTER)
                .and_then(|value| value.to_str().ok()?.parse::<u64>().ok())
                .unwrap_or(1);
            if seconds <= 1 {
                tokio::time::sleep(Duration::from_secs(seconds)).await;
                response = send().await?;
            }
        }
        if !response.status().is_success() {
            return Err(NotionError::InvalidResponse);
        }
        Ok(response.json().await?)
    }

    async fn source_id(&self) -> Result<String, NotionError> {
        if let Some(id) = &self.data_source_id {
            return Ok(id.clone());
        }
        // Search matches substrings. Never choose between multiple workspaces or stages.
        let sources: List<DataSource> = self
            .post(
                "/search",
                &json!({
                    "query": "Bookmark",
                    "filter": {"property": "object", "value": "data_source"},
                    "page_size": 2
                }),
            )
            .await?;
        match sources.results.as_slice() {
            [source] if !sources.has_more => Ok(source.id.clone()),
            _ => Err(NotionError::DataSource),
        }
    }
}

impl BookmarkRepository for NotionBookmarkRepository {
    type Error = NotionError;

    async fn list(&self) -> Result<Vec<Bookmark>, Self::Error> {
        let id = self.source_id().await?;
        if id.is_empty() || !id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
            return Err(NotionError::DataSource);
        }
        let path = format!("/data_sources/{id}/query");
        let mut body = json!({"page_size": 100});
        let mut cursors = HashSet::new();
        let mut bookmarks = Vec::new();
        loop {
            let page: List<Page> = self.post(&path, &body).await?;
            if page
                .request_status
                .is_some_and(|status| status.kind == "incomplete")
            {
                return Err(NotionError::InvalidResponse);
            }
            for result in page.results {
                bookmarks.push(result.into_bookmark()?);
            }
            match (page.has_more, page.next_cursor) {
                (false, None) => return Ok(bookmarks),
                (true, Some(cursor)) if !cursor.is_empty() && cursors.insert(cursor.clone()) => {
                    body["start_cursor"] = Value::String(cursor);
                }
                _ => return Err(NotionError::InvalidResponse),
            }
        }
    }
}

#[derive(Deserialize)]
struct List<T> {
    results: Vec<T>,
    has_more: bool,
    next_cursor: Option<String>,
    request_status: Option<RequestStatus>,
}

#[derive(Deserialize)]
struct RequestStatus {
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct DataSource {
    id: String,
}

#[derive(Deserialize)]
struct Page {
    object: String,
    id: String,
    url: String,
    icon: Option<Value>,
    properties: Properties,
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
        title: Vec<RichText>,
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

#[derive(Deserialize)]
struct RichText {
    plain_text: String,
}

impl Page {
    fn into_bookmark(self) -> Result<Bookmark, NotionError> {
        let properties = self.properties;
        let ("page", Property::Title { title }, Property::Url { url }) =
            (self.object.as_str(), properties.name, properties.url)
        else {
            return Err(NotionError::InvalidResponse);
        };
        Ok(Bookmark {
            id: self.id,
            name: title.into_iter().map(|text| text.plain_text).collect(),
            url: url.unwrap_or_default(),
            favicon: self.icon.as_ref().and_then(page_icon),
            tag: match properties.tag {
                Property::Select { select } => select,
                _ => None,
            },
            nsfw: !matches!(properties.nsfw, Property::Checkbox { checkbox: false }),
            favorite: matches!(properties.favorite, Property::Checkbox { checkbox: true }),
            notion_url: self.url,
        })
    }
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
