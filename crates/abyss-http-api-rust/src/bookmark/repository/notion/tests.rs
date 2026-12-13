use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};

use axum::{
    Json, Router,
    http::{HeaderMap, header},
    response::Redirect,
    routing::post,
};
use tokio::{net::TcpListener, time::timeout};

use super::*;

const ID: &str = "00000000-0000-0000-0000-000000000001";
const QUERY: &str = "/v1/data_sources/00000000-0000-0000-0000-000000000001/query";

fn page(id: &str) -> Value {
    json!({
        "object": "page", "id": id, "url": format!("https://www.notion.so/{id}"),
        "icon": {"type": "external", "external": {"url": "https://example.com/icon"}},
        "properties": {
            "Name": {"type": "title", "title": [{"plain_text": "  Rust "}, {"plain_text": "本"}]},
            "URL": {"type": "url", "url": "https://example.com"},
            "Tag": {"type": "select", "select": {"id": "tag", "name": "Docs", "color": "blue"}},
            "NSFW": {"type": "checkbox", "checkbox": false},
            "Favorite": {"type": "checkbox", "checkbox": true}
        }
    })
}

async fn list(stub: Router, source: Option<&str>) -> Result<Vec<Bookmark>, NotionError> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind Notion stub");
    let api = format!(
        "http://{}/v1",
        listener.local_addr().expect("bound address")
    );
    let repository =
        NotionBookmarkRepository::new(api, Some("test-token".into()), source.map(str::to_owned))?;
    tokio::select! {
        result = axum::serve(listener, stub) => panic!("Notion stub stopped early: {result:?}"),
        result = timeout(Duration::from_secs(5), repository.list()) => result.expect("Notion lookup timed out"),
    }
}

#[tokio::test]
async fn discovers_one_source_and_follows_opaque_cursors() -> Result<(), NotionError> {
    let stub = Router::new()
        .route(
            "/v1/search",
            post(|Json(body): Json<Value>| async move {
                assert_eq!(body["query"], "Bookmark");
                assert_eq!(
                    body["filter"],
                    json!({"property":"object", "value":"data_source"})
                );
                Json(json!({"results":[{"id":ID}], "has_more":false}))
            }),
        )
        .route(
            QUERY,
            post(|headers: HeaderMap, Json(body): Json<Value>| async move {
                assert_eq!(headers[header::AUTHORIZATION], "Bearer test-token");
                assert_eq!(headers["notion-version"], "2026-03-11");
                let cursor = "opaque/2?+==";
                if body.get("start_cursor").is_none() {
                    Json(json!({"results":[page("one")], "has_more":true, "next_cursor":cursor}))
                } else {
                    assert_eq!(body["start_cursor"], cursor);
                    let mut second = page("two");
                    second["properties"]["Name"]["title"] = json!([]);
                    second["properties"]["URL"]["url"] = Value::Null;
                    second["properties"]["Tag"] = json!({"type":"multi_select", "multi_select":[]});
                    second["properties"]["NSFW"] = json!({"type":"number"});
                    second["properties"]["Favorite"] = json!({"type":"number"});
                    second["icon"] = Value::Null;
                    Json(json!({"results":[second], "has_more":false, "next_cursor":null}))
                }
            }),
        );
    let bookmarks = list(stub, None).await?;
    let [first, second] = bookmarks.as_slice() else {
        panic!("expected both pages")
    };
    assert_eq!(first.id, "one");
    assert_eq!(first.name, "  Rust 本");
    assert_eq!(first.url, "https://example.com");
    assert_eq!(first.notion_url, "https://www.notion.so/one");
    assert_eq!(first.favicon.as_deref(), Some("https://example.com/icon"));
    let tag = first.tag.as_ref().expect("selected tag");
    assert_eq!(
        (tag.id.as_str(), tag.name.as_str(), tag.color.as_str()),
        ("tag", "Docs", "blue")
    );
    assert!(!first.nsfw && first.favorite);
    assert_eq!(second.id, "two");
    assert!(second.name.is_empty() && second.url.is_empty());
    assert!(second.tag.is_none() && second.favicon.is_none());
    assert!(second.nsfw && !second.favorite);
    Ok(())
}

#[tokio::test]
async fn configured_source_skips_search_and_retries_one_rate_limit() -> Result<(), NotionError> {
    let calls = Arc::new(AtomicUsize::new(0));
    let counter = calls.clone();
    let stub = Router::new().route(
        QUERY,
        post(move || {
            let first = counter.fetch_add(1, Ordering::Relaxed) == 0;
            async move {
                let status = if first {
                    StatusCode::TOO_MANY_REQUESTS
                } else {
                    StatusCode::OK
                };
                (
                    status,
                    [(RETRY_AFTER, "0")],
                    Json(json!({"has_more": false,"results":[]})),
                )
            }
        }),
    );
    assert!(list(stub, Some(ID)).await?.is_empty());
    assert_eq!(calls.load(Ordering::Relaxed), 2);
    Ok(())
}

#[tokio::test]
async fn refuses_missing_or_ambiguous_sources() {
    for results in [json!([]), json!([{"id":ID}, {"id":"aaaa"}])] {
        let stub = Router::new().route(
            "/v1/search",
            post(async move || Json(json!({"results": results, "has_more": false}))),
        );
        assert!(matches!(
            list(stub, None).await,
            Err(NotionError::DataSource)
        ));
    }
}

#[tokio::test]
async fn rejects_partial_pages_incomplete_queries_and_invalid_pagination() {
    let mut missing_tag = page("bad");
    missing_tag["properties"]
        .as_object_mut()
        .expect("properties")
        .remove("Tag");
    for body in [
        json!({"results":[page("one"), {"id":"partial", "object":"page"}], "has_more":false}),
        json!({"results":[missing_tag], "has_more":false}),
        json!({"results":[page("one")], "has_more":false, "request_status":{"type":"incomplete"}}),
        json!({"results":[page("one")], "has_more":true, "next_cursor":null}),
        json!({"results":[page("one")], "has_more":false, "next_cursor":"unexpected"}),
        json!({"results":[page("one")], "has_more":true, "next_cursor":"repeated"}),
    ] {
        let stub = Router::new().route(QUERY, post(async move || Json(body)));
        assert!(list(stub, Some(ID)).await.is_err());
    }
}

#[tokio::test]
async fn rejects_missing_credentials_before_sending_a_request() -> Result<(), NotionError> {
    for token in [None, Some("  ".into())] {
        let repository = NotionBookmarkRepository::new("http://127.0.0.1:0".into(), token, None)?;
        assert!(matches!(
            repository.list().await,
            Err(NotionError::MissingToken)
        ));
    }
    Ok(())
}

#[tokio::test]
async fn does_not_follow_redirects() {
    let stub = Router::new()
        .route(QUERY, post(async || Redirect::temporary("/elsewhere")))
        .route(
            "/elsewhere",
            post(async || Json(json!({"results":[], "has_more":false}))),
        );
    assert!(matches!(
        list(stub, Some(ID)).await,
        Err(NotionError::InvalidResponse)
    ));
}

#[test]
fn maps_notion_page_icons() {
    for (icon, expected) in [
        (json!({"type":"emoji", "emoji":"☀️"}), Some("☀️")),
        (
            json!({"type":"file", "file":{"url":"file-url"}}),
            Some("file-url"),
        ),
        (
            json!({"type":"custom_emoji", "custom_emoji":{"url":"custom-url"}}),
            Some("custom-url"),
        ),
        (json!({"type":"custom_emoji", "custom_emoji":{}}), None),
        (json!({"type":"icon", "icon":{"name":"star"}}), Some("star")),
        (json!({"type":"unknown"}), None),
    ] {
        assert_eq!(page_icon(&icon).as_deref(), expected);
    }
}
