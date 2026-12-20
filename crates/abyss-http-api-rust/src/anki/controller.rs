use std::{fmt, marker::PhantomData, sync::Arc};

use axum::{
    Json,
    extract::{
        Path, Query, State,
        rejection::{JsonRejection, PathRejection, QueryRejection},
    },
    http::StatusCode,
    response::{IntoResponse, Response},
};
use jiff::Timestamp;
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{MapAccess, Visitor, value::MapAccessDeserializer},
};
use utoipa::{
    PartialSchema, ToSchema,
    openapi::{
        ObjectBuilder, RefOr,
        schema::{AdditionalProperties, AnyOfBuilder, Schema},
    },
};
use uuid::Uuid;

use super::{
    AnkiRepository, Card,
    spec::{AnkiBlocks, sections},
    use_case::{Anki, Error},
};
use crate::collection::{ErrorResponse, INTERNAL_ERROR, TagResponse};

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (status, error) = match self {
            Self::InvalidInput => (
                StatusCode::BAD_REQUEST,
                ErrorResponse {
                    error: "Invalid request",
                },
            ),
            Self::NotFound => (
                StatusCode::NOT_FOUND,
                ErrorResponse {
                    error: "Card not found",
                },
            ),
            Self::IncompleteQueue => (
                StatusCode::BAD_GATEWAY,
                ErrorResponse {
                    error: "Incomplete Anki query",
                },
            ),
            Self::TooDeep => (
                StatusCode::INTERNAL_SERVER_ERROR,
                ErrorResponse {
                    error: "Card exceeds the renderer nesting limit",
                },
            ),
            Self::QueueUnavailable { kind, status } => {
                let failure = crate::logging::Failure {
                    kind,
                    upstream_status: status,
                };
                return (axum::Extension(failure), Self::Unavailable.into_response())
                    .into_response();
            }
            Self::Unavailable => (StatusCode::INTERNAL_SERVER_ERROR, INTERNAL_ERROR),
        };
        (status, Json(error)).into_response()
    }
}

#[derive(Serialize, ToSchema)]
pub(super) struct AnkiResponse {
    #[schema(format = "uuid")]
    page_id: String,
    #[schema(required = true)]
    title: Option<String>,
    #[schema(required = true)]
    description: Option<String>,
    /// Defaults to 2.5 if the Notion number is blank.
    ease_factor: f64,
    /// Defaults to zero if the Notion number is blank.
    #[schema(format = Int64, minimum = 0, maximum = 4_294_967_295_u32)]
    repetition_count: u32,
    /// A blank Notion date is due immediately and uses the server's current time.
    #[schema(format = "date-time")]
    next_review_at: String,
    /// Due at the time the server generated this response.
    is_due: bool,
    /// Manually set flag, independent of the schedule.
    is_review_required: bool,
    in_trash: bool,
    tags: Vec<TagResponse>,
    #[schema(format = "uri")]
    url: String,
    #[schema(format = "date-time")]
    created_at: String,
    #[schema(format = "date-time")]
    updated_at: String,
}

impl AnkiResponse {
    fn from_card(card: Card, at: Timestamp) -> Self {
        Self {
            page_id: card.page_id.to_string(),
            title: card.title,
            description: card.description,
            ease_factor: card.schedule.ease_factor,
            repetition_count: card.schedule.repetition_count,
            next_review_at: card.schedule.timestamp(),
            is_due: card.schedule.next_review_at <= at,
            is_review_required: card.is_review_required,
            in_trash: card.in_trash,
            tags: card.tags.into_iter().map(Into::into).collect(),
            url: card.url,
            created_at: card.created_at,
            updated_at: card.updated_at,
        }
    }
}

#[derive(Serialize, ToSchema)]
pub(super) struct AnkiPage {
    items: Vec<AnkiResponse>,
    #[schema(required = true)]
    next_cursor: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ListQuery {
    page_size: Option<u8>,
    next_cursor: Option<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct CreateAnkiRequest {
    /// Defaults to "No Title" when omitted or null.
    #[schema(max_length = 2000)]
    title: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct UpdateAnkiRequest {
    is_review_required: Option<bool>,
    in_trash: Option<bool>,
}

impl ToSchema for UpdateAnkiRequest {}

impl PartialSchema for UpdateAnkiRequest {
    fn schema() -> RefOr<Schema> {
        // Either flag must be non-null. Both may be supplied, hence anyOf rather
        // than the exclusive oneOf generated for untagged Rust enums.
        let flags = |required, optional| {
            ObjectBuilder::new()
                .property(required, bool::schema())
                .required(required)
                .property(optional, Option::<bool>::schema())
                .additional_properties(Some(AdditionalProperties::FreeForm(false)))
        };
        AnyOfBuilder::new()
            .description(Some(
                "Set at least one flag. Only the review endpoint can change scheduling.",
            ))
            .item(flags("in_trash", "is_review_required"))
            .item(flags("is_review_required", "in_trash"))
            .into()
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(super) struct ReviewAnkiRequest {
    /// 0–2 reset repetitions; 3–5 advance the schedule.
    #[schema(minimum = 0, maximum = 5)]
    rating: u8,
}

// Serde also accepts positional arrays for structs. Require an object so e.g.
// `[false, true]` cannot silently move a card to Trash.
pub(super) struct Object<T>(T);

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Object<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ObjectVisitor<T>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>> Visitor<'de> for ObjectVisitor<T> {
            type Value = Object<T>;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a JSON object")
            }

            fn visit_map<M: MapAccess<'de>>(self, map: M) -> Result<Self::Value, M::Error> {
                T::deserialize(MapAccessDeserializer::new(map)).map(Object)
            }
        }
        deserializer.deserialize_map(ObjectVisitor(PhantomData))
    }
}

type Input<T> = Result<Json<Object<T>>, JsonRejection>;

fn input<T>(body: Input<T>) -> Result<T, Error> {
    body.map(|Json(Object(fields))| fields)
        .map_err(|_| Error::InvalidInput)
}

type PageId = Result<Path<Uuid>, PathRejection>;

fn page_id(path: PageId) -> Result<Uuid, Error> {
    path.map(|Path(id)| id).map_err(|_| Error::InvalidInput)
}

/// List cards in Notion's ascending `nextReviewAt` order, including blank and future dates.
#[utoipa::path(get, path = "/anki", tag = "anki",
    params(
        ("page_size" = Option<u8>, Query, minimum = 1, maximum = 100, description = "Cards per page (default 100)"),
        ("next_cursor" = Option<String>, Query, min_length = 1, description = "Opaque cursor from the previous page")
    ),
    responses(
        (status = 200, description = "One page of cards", body = AnkiPage, headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 400, description = "Invalid pagination", body = ErrorResponse),
        (status = 500, description = "Anki source unavailable", body = ErrorResponse, example = json!(INTERNAL_ERROR)),
        (status = 502, description = "Incomplete query: Notion limits a query to 10,000 results", body = ErrorResponse)
    )
)]
pub(super) async fn list_anki<R: AnkiRepository>(
    State(anki): State<Arc<Anki<R>>>,
    query: Result<Query<ListQuery>, QueryRejection>,
) -> Result<Json<AnkiPage>, Error> {
    let Query(query) = query.map_err(|_| Error::InvalidInput)?;
    let page = anki
        .list(query.page_size.unwrap_or(100), query.next_cursor.as_deref())
        .await?;
    let at = Timestamp::now();
    Ok(Json(AnkiPage {
        items: page
            .items
            .into_iter()
            .map(|card| AnkiResponse::from_card(card, at))
            .collect(),
        next_cursor: page.next_cursor,
    }))
}

/// Read current card metadata, without loading the document.
#[utoipa::path(get, path = "/anki/{page_id}", tag = "anki",
    params(("page_id" = String, Path, format = "uuid")),
    responses(
        (status = 200, description = "Current card metadata", body = AnkiResponse, headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 400, description = "Invalid page ID", body = ErrorResponse),
        (status = 404, description = "Card not found", body = ErrorResponse),
        (status = 500, description = "Anki source unavailable", body = ErrorResponse)
    )
)]
pub(super) async fn get_anki<R: AnkiRepository>(
    State(anki): State<Arc<Anki<R>>>,
    id: PageId,
) -> Result<Json<AnkiResponse>, Error> {
    let card = anki.get(page_id(id)?).await?;
    Ok(Json(AnkiResponse::from_card(card, Timestamp::now())))
}

/// Read front, back and explanation as independent Elmethis JSON Render documents.
#[utoipa::path(get, path = "/anki/{page_id}/blocks", tag = "anki",
    params(("page_id" = String, Path, format = "uuid")),
    responses(
        (status = 200, description = "Three JSON Render sections", body = AnkiBlocks, headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 400, description = "Invalid page ID", body = ErrorResponse),
        (status = 404, description = "Card not found", body = ErrorResponse),
        (status = 500, description = "Card content unavailable or exceeds 64 JSON Render levels", body = ErrorResponse)
    )
)]
pub(super) async fn anki_blocks<R: AnkiRepository>(
    State(anki): State<Arc<Anki<R>>>,
    id: PageId,
) -> Result<Json<AnkiBlocks>, Error> {
    let tree = anki.blocks(page_id(id)?).await?;
    let blocks = sections(&tree);
    if !blocks.fits_renderer() {
        return Err(Error::TooDeep);
    }
    Ok(Json(blocks))
}

/// Create an immediately due card with the three blank sections.
#[utoipa::path(post, path = "/anki", tag = "anki", request_body = CreateAnkiRequest,
    responses(
        (status = 201, description = "New card metadata", body = AnkiResponse, headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 400, description = "Invalid card template request", body = ErrorResponse),
        (status = 500, description = "Card creation not confirmed", body = ErrorResponse)
    )
)]
pub(super) async fn create_anki<R: AnkiRepository>(
    State(anki): State<Arc<Anki<R>>>,
    body: Input<CreateAnkiRequest>,
) -> Result<impl IntoResponse, Error> {
    let card = anki.create(input(body)?.title.as_deref()).await?;
    Ok((
        StatusCode::CREATED,
        Json(AnkiResponse::from_card(card, Timestamp::now())),
    ))
}

/// Set the manual review flag, move a card to Notion Trash, or restore it.
#[utoipa::path(patch, path = "/anki/{page_id}", tag = "anki", request_body = UpdateAnkiRequest,
    params(("page_id" = String, Path, format = "uuid")),
    responses(
        (status = 200, description = "Saved card metadata", body = AnkiResponse, headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 400, description = "Invalid page ID or flags", body = ErrorResponse),
        (status = 404, description = "Card not found", body = ErrorResponse),
        (status = 500, description = "Card update not confirmed", body = ErrorResponse)
    )
)]
pub(super) async fn update_anki<R: AnkiRepository>(
    State(anki): State<Arc<Anki<R>>>,
    id: PageId,
    body: Input<UpdateAnkiRequest>,
) -> Result<Json<AnkiResponse>, Error> {
    let request = input(body)?;
    let card = anki
        .set_flags(page_id(id)?, request.is_review_required, request.in_trash)
        .await?;
    Ok(Json(AnkiResponse::from_card(card, Timestamp::now())))
}

/// Grade once using the current stored schedule and server clock. Do not retry automatically.
#[utoipa::path(post, path = "/anki/{page_id}/reviews", tag = "anki", request_body = ReviewAnkiRequest,
    params(("page_id" = String, Path, format = "uuid")),
    responses(
        (status = 200, description = "Saved review schedule and card metadata", body = AnkiResponse, headers(("Cache-Control" = String, description = "private, no-store"))),
        (status = 400, description = "Invalid page ID or rating", body = ErrorResponse),
        (status = 404, description = "Card not found", body = ErrorResponse),
        (status = 500, description = "Review not confirmed", body = ErrorResponse)
    )
)]
pub(super) async fn review_anki<R: AnkiRepository>(
    State(anki): State<Arc<Anki<R>>>,
    id: PageId,
    body: Input<ReviewAnkiRequest>,
) -> Result<Json<AnkiResponse>, Error> {
    let card = anki.review(page_id(id)?, input(body)?.rating).await?;
    Ok(Json(AnkiResponse::from_card(card, Timestamp::now())))
}
