//! Bookmark list contract through the production HTTP stack.

mod common;

use abyss_http_api_rust::{
    app,
    bookmark::{Bookmark, BookmarkTag},
    health::DefaultHealthRepository,
};
use axum::http::{StatusCode, header};
use common::{StubBookmarkRepository, StubEnglishPhraseRepository, TestResult, request};
use serde_json::{Value, json};

#[tokio::test]
async fn returns_bookmarks_in_order_with_the_original_palette() -> TestResult {
    let bookmark = Bookmark {
        id: "first".into(),
        name: "Example".into(),
        url: "https://example.com".into(),
        favicon: Some("⭐".into()),
        tag: Some(BookmarkTag {
            id: "tag-1".into(),
            name: "Reading".into(),
            color: "gray".into(),
        }),
        nsfw: false,
        favorite: true,
        notion_url: "https://www.notion.so/first".into(),
    };
    let second = Bookmark {
        id: "second".into(),
        favicon: None,
        tag: None,
        notion_url: "https://www.notion.so/second".into(),
        ..bookmark.clone()
    };
    let router = app(
        DefaultHealthRepository,
        StubBookmarkRepository(Some(vec![bookmark, second])),
        StubEnglishPhraseRepository(None),
        common::offline_anki(),
    );
    let response = request(router, "GET", "/api/rust/bookmark").await?;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "application/json");
    assert_eq!(
        response.headers()[header::CACHE_CONTROL],
        "private, no-store"
    );
    assert_eq!(
        serde_json::from_slice::<Value>(response.body())?,
        json!([
            {
                "id": "first", "name": "Example", "url": "https://example.com", "favicon": "⭐",
                "tag": { "id": "tag-1", "name": "Reading", "color": "#59b57c" },
                "nsfw": false, "favorite": true, "notion_url": "https://www.notion.so/first"
            },
            {
                "id": "second", "name": "Example", "url": "https://example.com", "favicon": null,
                "tag": null, "nsfw": false, "favorite": true, "notion_url": "https://www.notion.so/second"
            }
        ])
    );
    Ok(())
}

#[tokio::test]
async fn empty_source_returns_an_empty_list() -> TestResult {
    let router = app(
        DefaultHealthRepository,
        StubBookmarkRepository(Some(vec![])),
        StubEnglishPhraseRepository(None),
        common::offline_anki(),
    );
    let response = request(router, "GET", "/api/rust/bookmark").await?;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.body().as_ref(), b"[]");
    Ok(())
}

#[tokio::test]
async fn hides_dependency_errors_and_does_not_accept_writes() -> TestResult {
    let router = app(
        DefaultHealthRepository,
        StubBookmarkRepository(None),
        StubEnglishPhraseRepository(None),
        common::offline_anki(),
    );
    let response = request(router.clone(), "GET", "/api/rust/bookmark").await?;
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "application/json");
    assert_eq!(
        response.headers()[header::CACHE_CONTROL],
        "private, no-store"
    );
    assert_eq!(
        serde_json::from_slice::<Value>(response.body())?,
        json!({"error":"Internal Server Error"})
    );
    let response = request(router, "POST", "/api/rust/bookmark").await?;
    assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    Ok(())
}
