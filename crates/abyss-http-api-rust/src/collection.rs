use axum::{
    Json,
    http::{StatusCode, header},
    response::IntoResponse,
};
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Serialize, ToSchema)]
pub(crate) struct ErrorResponse {
    pub(crate) error: &'static str,
}

pub(crate) const INTERNAL_ERROR: ErrorResponse = ErrorResponse {
    error: "Internal Server Error",
};

/// A Notion select or multi-select option.
#[derive(Clone, serde::Deserialize)]
pub struct Tag {
    /// Select option ID.
    pub id: String,
    /// Category label.
    pub name: String,
    /// Notion color name.
    pub color: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct TagResponse {
    id: String,
    name: String,
    #[schema(pattern = "^#[0-9a-fA-F]{6}$")]
    color: &'static str,
}

impl From<Tag> for TagResponse {
    fn from(tag: Tag) -> Self {
        Self {
            id: tag.id,
            name: tag.name,
            // Preserve the original palette, including the shared gray/green value.
            color: match tag.color.as_str() {
                "blue" => "#6987b8",
                "brown" => "#a17c5b",
                "gray" | "green" => "#59b57c",
                "orange" => "#d48b70",
                "pink" => "#c9699e",
                "purple" => "#9771bd",
                "red" => "#c56565",
                "yellow" => "#cdb57b",
                _ => "#868e9c",
            },
        }
    }
}

pub(crate) fn private_list<T, R: Serialize>(
    items: Option<Vec<T>>,
    convert: fn(T) -> R,
) -> impl IntoResponse {
    let response = match items {
        Some(items) => Json(items.into_iter().map(convert).collect::<Vec<_>>()).into_response(),
        None => (StatusCode::INTERNAL_SERVER_ERROR, Json(INTERNAL_ERROR)).into_response(),
    };
    ([(header::CACHE_CONTROL, "private, no-store")], response)
}
