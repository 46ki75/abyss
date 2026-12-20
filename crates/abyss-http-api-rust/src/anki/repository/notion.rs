use std::time::Duration;

use jiff::{Timestamp, civil, tz::TimeZone};
use nia::{BlockKind, BlockTree, ChildBlock, ChildrenPage, FetchLimits, SendBlockSource};
use reqwest::{Method, Url};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::timeout;
use uuid::Uuid;

use super::{AnkiRepository, Card, CardPage, Change, ListError, Schedule, Tag};
use crate::notion::{DataSource, NotionError, PlainText};

#[cfg(test)]
mod tests;

/// Reads and writes cards in the configured Anki data source.
pub struct NotionAnkiRepository(DataSource);

// A blank Notion cell is valid on read, but cannot confirm a schedule we just wrote.
enum SchedulePolicy {
    AllowBlanks,
    RequireSaved,
}

impl NotionAnkiRepository {
    /// Anki uses `NOTION_TOKEN` and `NOTION_ANKI_DATA_SOURCE_ID`.
    pub fn from_env() -> Result<Self, reqwest::Error> {
        DataSource::from_env("NOTION_ANKI_DATA_SOURCE_ID").map(Self)
    }

    /// Missing configuration fails on use, not during startup or OpenAPI export.
    pub fn new(token: Option<String>, source: Option<String>) -> Result<Self, reqwest::Error> {
        DataSource::configured(token, source).map(Self)
    }

    fn source_id(&self) -> Result<Uuid, NotionError> {
        self.0.id()?.parse().map_err(|_| NotionError::DataSource)
    }

    async fn write(
        &self,
        id: Option<Uuid>,
        body: Value,
        policy: SchedulePolicy,
    ) -> Result<Card, NotionError> {
        let source = self.source_id()?;
        let request = match id {
            Some(id) => self.0.request(Method::PATCH, &format!("pages/{id}"))?,
            None => self.0.request(Method::POST, "pages")?,
        };
        // Do not replay a mutation when the outcome of the first write is unknown.
        let response = request.json(&body).send().await?;
        let page: Page = DataSource::decode(response).await?;
        page.into_card(source, id, policy)
    }
}

impl From<NotionError> for ListError<NotionError> {
    fn from(error: NotionError) -> Self {
        match error {
            NotionError::IncompleteQuery => Self::Incomplete,
            other => Self::Source(other),
        }
    }
}

impl AnkiRepository for NotionAnkiRepository {
    type Error = NotionError;

    fn list_failure(error: &NotionError) -> (&'static str, Option<u16>) {
        match error {
            NotionError::MissingToken | NotionError::DataSource => ("anki.configuration", None),
            NotionError::NotFound => ("anki.upstream", Some(404)),
            NotionError::Status(status) => ("anki.upstream", Some(status.as_u16())),
            NotionError::Request(e) if e.is_timeout() => ("anki.timeout", None),
            NotionError::Request(e) if e.is_decode() => ("anki.decode", None),
            NotionError::Request(_) => ("anki.transport", None),
            NotionError::InvalidMetadata(kind) => (kind, None),
            NotionError::InvalidResponse | NotionError::IncompleteQuery => {
                ("anki.invalid_response", None)
            }
        }
    }

    async fn list(
        &self,
        size: u8,
        cursor: Option<&str>,
    ) -> Result<CardPage, ListError<Self::Error>> {
        let source = self.source_id()?;
        let mut body = json!({
            "page_size": size,
            "sorts": [{"property":"nextReviewAt", "direction":"ascending"}]
        });
        if let Some(cursor) = cursor {
            body["start_cursor"] = json!(cursor);
        }
        let (pages, next_cursor) = self.0.query_page::<Page>(&body).await?;
        let items = pages
            .into_iter()
            .map(|page| {
                page.into_card(source, None, SchedulePolicy::AllowBlanks)
                    .map_err(|err| match err {
                        NotionError::InvalidMetadata(_) => err,
                        _ => NotionError::InvalidMetadata("anki.card_metadata"),
                    })
            })
            .collect::<Result<_, _>>()?;
        Ok(CardPage { items, next_cursor })
    }

    async fn get(&self, id: Uuid) -> Result<Option<Card>, Self::Error> {
        let source = self.source_id()?;
        let request = self.0.request(Method::GET, &format!("pages/{id}"))?;
        match DataSource::read::<Page>(request)
            .await
            .and_then(|page| page.into_card(source, Some(id), SchedulePolicy::AllowBlanks))
        {
            Ok(card) => Ok(Some(card)),
            Err(NotionError::NotFound) => Ok(None),
            Err(error) => Err(error),
        }
    }

    async fn blocks(&self, card: &Card) -> Result<BlockTree, Self::Error> {
        let limits = FetchLimits::default().max_requests(100).max_blocks(2_000);
        let id = card.page_id.to_string();
        timeout(Duration::from_secs(30), limits.fetch_tree_send(self, &id))
            .await
            .map_err(|_| NotionError::InvalidResponse)?
            .map_err(|err| match err {
                nia::FetchError::Source(error) => error,
                _ => NotionError::InvalidResponse,
            })
    }

    async fn create(&self, title: &str, schedule: Schedule) -> Result<Card, Self::Error> {
        let mut properties = schedule_properties(schedule);
        properties["title"] = json!({"title":[{"type":"text","text":{"content":title}}]});
        let children: Vec<_> = ["front", "back", "explanation"]
            .into_iter()
            .flat_map(|section| {
                [
                    json!({"object":"block", "type":"heading_1", "heading_1":{"rich_text":[{
                        "type":"text", "text":{"content":section}, "annotations":{"color":"brown"}
                    }]}}),
                    json!({"object":"block", "type":"paragraph", "paragraph":{"rich_text":[]}}),
                ]
            })
            .collect();
        self.write(
            None,
            json!({
                "parent":{"type":"data_source_id", "data_source_id":self.source_id()?},
                "properties":properties, "children":children,
            }),
            SchedulePolicy::RequireSaved,
        )
        .await
    }

    async fn update(&self, card: &Card, change: Change) -> Result<Card, Self::Error> {
        let mut body = json!({});
        let policy = match change {
            Change::Review(schedule) => {
                body["properties"] = schedule_properties(schedule);
                SchedulePolicy::RequireSaved
            }
            Change::Flags {
                is_review_required,
                in_trash,
            } => {
                if let Some(required) = is_review_required {
                    body["properties"] = json!({"isReviewRequired":{"checkbox": required}});
                }
                if let Some(trashed) = in_trash {
                    body["in_trash"] = json!(trashed);
                }
                SchedulePolicy::AllowBlanks
            }
        };
        self.write(Some(card.page_id), body, policy).await
    }
}

impl SendBlockSource for NotionAnkiRepository {
    type Error = NotionError;

    async fn list_children(
        &self,
        parent: &str,
        cursor: Option<&str>,
    ) -> Result<ChildrenPage, Self::Error> {
        let parent = Uuid::parse_str(parent).map_err(|_| NotionError::InvalidResponse)?;
        let mut request = self
            .0
            .request(Method::GET, &format!("blocks/{parent}/children"))?;
        if let Some(cursor) = cursor {
            request = request.query(&[("start_cursor", cursor)]);
        }
        let mut page: ChildrenPage = DataSource::read(request).await?;
        // A nested page or database is a link, not part of the card. Prevent
        // Nia from requesting its contents, even when Notion reports children.
        for child in &mut page.results {
            if let ChildBlock::Full(block) = child
                && matches!(
                    block.kind,
                    BlockKind::ChildPage { .. } | BlockKind::ChildDatabase { .. }
                )
            {
                block.has_children = false;
            }
        }
        Ok(page)
    }
}

fn schedule_properties(schedule: Schedule) -> Value {
    json!({
        "easeFactor":{"number":schedule.ease_factor},
        "repetitionCount":{"number":schedule.repetition_count},
        "nextReviewAt":{"date":{"start":schedule.timestamp()}},
    })
}

#[derive(Deserialize)]
struct Page {
    object: String,
    id: Uuid,
    parent: Parent,
    created_time: String,
    last_edited_time: String,
    url: String,
    in_trash: bool,
    // Check ownership before interpreting a possibly unrelated page's properties.
    properties: Value,
}

#[derive(Deserialize)]
#[serde(tag = "type")]
enum Parent {
    #[serde(rename = "data_source_id")]
    Source { data_source_id: Uuid },
    #[serde(other)]
    Other,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Properties {
    title: Property,
    description: Property,
    ease_factor: Property,
    repetition_count: Property,
    next_review_at: Property,
    tags: Property,
    is_review_required: Property,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Property {
    Title {
        title: Vec<PlainText>,
    },
    RichText {
        rich_text: Vec<PlainText>,
    },
    // Notion sends explicit nulls for blank cells. A missing key is malformed.
    Number {
        #[serde(deserialize_with = "Option::deserialize")]
        number: Option<f64>,
    },
    Date {
        #[serde(deserialize_with = "Option::deserialize")]
        date: Option<Date>,
    },
    MultiSelect {
        multi_select: Vec<Tag>,
    },
    Checkbox {
        checkbox: bool,
    },
}

#[derive(Deserialize)]
struct Date {
    start: String,
    time_zone: Option<String>,
}

fn text(fragments: Vec<PlainText>) -> Option<String> {
    let text: String = fragments.into_iter().map(|t| t.plain_text).collect();
    let trimmed = crate::anki::trim_js(&text);
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

impl Date {
    fn due_at(&self) -> Result<Timestamp, jiff::Error> {
        // As in the original JavaScript client, date-only values start at UTC midnight.
        if let Ok(date) = civil::Date::strptime("%Y-%m-%d", &self.start) {
            return TimeZone::UTC.to_timestamp(date.into());
        }
        // Notion omits the offset for named zones. Jiff's compatible resolution
        // matches JS Date for skipped and repeated clock times.
        if let Some(zone) = &self.time_zone {
            return TimeZone::get(zone)?.to_timestamp(self.start.parse()?);
        }
        self.start.parse()
    }
}

impl Page {
    fn into_card(
        self,
        source: Uuid,
        expected: Option<Uuid>,
        policy: SchedulePolicy,
    ) -> Result<Card, NotionError> {
        if self.object != "page" || expected.is_some_and(|id| self.id != id) {
            return Err(NotionError::InvalidResponse);
        }
        if !matches!(self.parent, Parent::Source { data_source_id } if data_source_id == source) {
            return Err(NotionError::NotFound);
        }
        let Properties {
            title: Property::Title { title },
            description: Property::RichText { rich_text },
            ease_factor: Property::Number {
                number: ease_factor,
            },
            repetition_count: Property::Number { number: count },
            next_review_at: Property::Date { date },
            tags: Property::MultiSelect { multi_select: tags },
            is_review_required:
                Property::Checkbox {
                    checkbox: is_review_required,
                },
        } = serde_json::from_value(self.properties).map_err(|_| NotionError::InvalidResponse)?
        else {
            return Err(NotionError::InvalidResponse);
        };
        if !Url::parse(&self.url).is_ok_and(|url| matches!(url.scheme(), "http" | "https")) {
            return Err(NotionError::InvalidResponse);
        }
        if matches!(policy, SchedulePolicy::RequireSaved)
            && (ease_factor.is_none() || count.is_none() || date.is_none())
        {
            return Err(NotionError::InvalidResponse);
        }
        let mut schedule = Schedule::new(Timestamp::now());
        if let Some(ease) = ease_factor {
            schedule.ease_factor = ease;
        }
        if let Some(count) = count {
            // A float-to-u32 cast truncates and saturates like Internal's unsigned().
            schedule.repetition_count = count as u32;
        }
        if let Some(date) = date {
            schedule.next_review_at = date
                .due_at()
                .map_err(|_| NotionError::InvalidMetadata("anki.review_date"))?;
        }
        Ok(Card {
            page_id: self.id,
            title: text(title),
            description: text(rich_text),
            schedule,
            created_at: self.created_time,
            updated_at: self.last_edited_time,
            tags,
            url: self.url,
            is_review_required,
            in_trash: self.in_trash,
        })
    }
}
