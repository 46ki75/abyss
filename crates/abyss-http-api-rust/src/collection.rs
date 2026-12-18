use axum::{
    Json,
    http::{StatusCode, header},
    response::IntoResponse,
};
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Serialize, ToSchema)]
pub(crate) struct ErrorResponse {
    error: &'static str,
}

pub(crate) const INTERNAL_ERROR: ErrorResponse = ErrorResponse {
    error: "Internal Server Error",
};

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
