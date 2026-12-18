use std::{collections::HashSet, env, time::Duration};

use reqwest::{Client, StatusCode, header::RETRY_AFTER, redirect::Policy};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};

#[cfg(test)]
pub(crate) mod stub;

pub(crate) struct DataSource {
    client: Client,
    api: String,
    token: Option<String>,
    data_source_id: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum NotionError {
    #[error("Notion token is missing")]
    MissingToken,
    #[error("Notion data source ID is missing or invalid")]
    DataSource,
    #[error("Notion request failed")]
    Request(#[from] reqwest::Error),
    #[error("Unexpected Notion response")]
    InvalidResponse,
}

impl DataSource {
    pub(crate) fn from_env(id_variable: &str) -> Result<Self, reqwest::Error> {
        Self::new(
            "https://api.notion.com/v1".into(),
            env::var("NOTION_TOKEN").ok(),
            env::var(id_variable).ok(),
        )
    }

    pub(crate) fn new(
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

    async fn query_page<P: DeserializeOwned>(
        &self,
        id: &str,
        body: &Value,
    ) -> Result<QueryResponse<P>, NotionError> {
        let token = self
            .token
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or(NotionError::MissingToken)?;
        let send = || {
            self.client
                .post(format!("{}/data_sources/{id}/query", self.api))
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

    pub(crate) async fn query_all<P: DeserializeOwned, T>(
        &self,
        convert: fn(Page<P>) -> Result<T, NotionError>,
    ) -> Result<Vec<T>, NotionError> {
        let id = self
            .data_source_id
            .as_deref()
            .ok_or(NotionError::DataSource)?;
        if id.is_empty() || !id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
            return Err(NotionError::DataSource);
        }
        let mut body = json!({"page_size": 100});
        let mut cursors = HashSet::new();
        let mut items = Vec::new();
        loop {
            let page = self.query_page(id, &body).await?;
            if page
                .request_status
                .is_some_and(|status| status.kind == "incomplete")
            {
                return Err(NotionError::InvalidResponse);
            }
            for result in page.results {
                if result.object != "page" {
                    return Err(NotionError::InvalidResponse);
                }
                items.push(convert(result)?);
            }
            match (page.has_more, page.next_cursor) {
                (false, None) => return Ok(items),
                (true, Some(cursor)) if !cursor.is_empty() && cursors.insert(cursor.clone()) => {
                    body["start_cursor"] = Value::String(cursor);
                }
                _ => return Err(NotionError::InvalidResponse),
            }
        }
    }
}

#[derive(Deserialize)]
struct QueryResponse<P> {
    results: Vec<Page<P>>,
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
pub(crate) struct Page<P> {
    object: String,
    pub id: String,
    pub url: String,
    pub icon: Option<Value>,
    pub properties: P,
}

#[derive(Deserialize)]
pub(crate) struct PlainText {
    pub plain_text: String,
}
