use std::{collections::HashSet, env, time::Duration};

use reqwest::{Client, Method, RequestBuilder, StatusCode, header::RETRY_AFTER, redirect::Policy};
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
    #[error("Page not found in this data source")]
    NotFound,
    #[error("Notion query results are incomplete")]
    IncompleteQuery,
    #[error("Unexpected Notion response")]
    InvalidResponse,
    #[error("Unexpected Notion page metadata")]
    InvalidMetadata(&'static str),
    #[error("Notion rejected the request")]
    Status(StatusCode),
}

impl DataSource {
    pub(crate) fn from_env(id_variable: &str) -> Result<Self, reqwest::Error> {
        Self::configured(env::var("NOTION_TOKEN").ok(), env::var(id_variable).ok())
    }

    pub(crate) fn configured(
        token: Option<String>,
        id: Option<String>,
    ) -> Result<Self, reqwest::Error> {
        Self::new("https://api.notion.com/v1".into(), token, id)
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

    pub(crate) fn id(&self) -> Result<&str, NotionError> {
        self.data_source_id
            .as_deref()
            .filter(|id| !id.is_empty() && id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-'))
            .ok_or(NotionError::DataSource)
    }

    pub(crate) fn request(
        &self,
        method: Method,
        path: &str,
    ) -> Result<RequestBuilder, NotionError> {
        let token = self
            .token
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .ok_or(NotionError::MissingToken)?;
        Ok(self
            .client
            .request(method, format!("{}/{path}", self.api))
            .bearer_auth(token)
            .header("Notion-Version", "2026-03-11"))
    }

    // Only reads (including POST queries) are safe to retry.
    pub(crate) async fn read<T: DeserializeOwned>(
        request: RequestBuilder,
    ) -> Result<T, NotionError> {
        let mut response = request
            .try_clone()
            .ok_or(NotionError::InvalidResponse)?
            .send()
            .await?;
        // Notion also uses 529 for overload. Keep the existing one-retry
        // budget and never shorten Retry-After to fit it.
        if matches!(
            response.status().as_u16(),
            429 | 500 | 502 | 503 | 504 | 529
        ) {
            let delay = match response.headers().get(RETRY_AFTER) {
                Some(value) => value.to_str().ok().and_then(|s| s.parse::<u64>().ok()),
                None => Some(1),
            };
            if let Some(seconds @ 0..=1) = delay {
                drop(response);
                tokio::time::sleep(Duration::from_secs(seconds)).await;
                response = request.send().await?;
            }
        }
        Self::decode(response).await
    }

    pub(crate) async fn decode<T: DeserializeOwned>(
        response: reqwest::Response,
    ) -> Result<T, NotionError> {
        match response.status() {
            StatusCode::NOT_FOUND => Err(NotionError::NotFound),
            status if status.is_success() => Ok(response.json().await?),
            status if status.is_client_error() || status.is_server_error() => {
                Err(NotionError::Status(status))
            }
            _ => Err(NotionError::InvalidResponse),
        }
    }

    pub(crate) async fn query_page<T: DeserializeOwned>(
        &self,
        body: &Value,
    ) -> Result<(Vec<T>, Option<String>), NotionError> {
        let request = self.request(Method::POST, &format!("data_sources/{}/query", self.id()?))?;
        let page: QueryResponse<T> = Self::read(request.json(body)).await?;
        if page
            .request_status
            .is_some_and(|status| status.kind == "incomplete")
        {
            return Err(NotionError::IncompleteQuery);
        }
        match (page.has_more, page.next_cursor) {
            (false, None) => Ok((page.results, None)),
            (true, Some(cursor)) if !cursor.is_empty() && body["start_cursor"] != cursor => {
                Ok((page.results, Some(cursor)))
            }
            _ => Err(NotionError::InvalidResponse),
        }
    }

    pub(crate) async fn query_all<P: DeserializeOwned, T>(
        &self,
        convert: fn(Page<P>) -> Result<T, NotionError>,
    ) -> Result<Vec<T>, NotionError> {
        let mut body = json!({"page_size": 100});
        let mut cursors = HashSet::new();
        let mut items = Vec::new();
        loop {
            let (results, next_cursor) = self.query_page::<Page<P>>(&body).await?;
            for result in results {
                if result.object != "page" {
                    return Err(NotionError::InvalidResponse);
                }
                items.push(convert(result)?);
            }
            match next_cursor {
                None => return Ok(items),
                Some(cursor) if cursors.insert(cursor.clone()) => {
                    body["start_cursor"] = Value::String(cursor);
                }
                _ => return Err(NotionError::InvalidResponse),
            }
        }
    }
}

#[derive(Deserialize)]
struct QueryResponse<P> {
    results: Vec<P>,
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
