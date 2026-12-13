//! Verify the bookmark collection without depending on specific Notion records.

mod common;

use std::collections::HashSet;

use common::{TestResult, get_json};
use reqwest::{Url, header::CACHE_CONTROL};
use serde_json::Value;

#[tokio::test]
#[ignore = "requires a running Abyss deployment with a Notion bookmark source"]
async fn rust_lists_bookmarks() -> TestResult {
    let response = get_json("/api/rust/bookmark").await?;
    assert_eq!(response.headers()[CACHE_CONTROL], "private, no-store");

    // Response bodies and even deserialization errors can contain private bookmark data.
    let bookmarks = response
        .json::<Vec<Value>>()
        .await
        .map_err(|_| "expected a JSON array of bookmarks")?;
    let mut ids = HashSet::new();
    for bookmark in &bookmarks {
        let id = bookmark["id"].as_str().ok_or("expected a bookmark ID")?;
        assert!(
            !id.is_empty() && ids.insert(id),
            "empty or duplicate bookmark ID"
        );
        assert!(bookmark["name"].is_string());
        assert!(bookmark["url"].is_string());
        assert!(bookmark["nsfw"].is_boolean());
        assert!(bookmark["favorite"].is_boolean());
        let notion_url = bookmark["notion_url"]
            .as_str()
            .ok_or("expected a Notion URL")?;
        assert!(Url::parse(notion_url).is_ok_and(|url| url.scheme() == "https"));
        assert!(matches!(
            bookmark.get("favicon"),
            Some(Value::Null | Value::String(_))
        ));

        let tag = bookmark.get("tag").ok_or("missing bookmark tag")?;
        if !tag.is_null() {
            assert!(tag["id"].is_string());
            assert!(tag["name"].is_string());
            let color = tag["color"].as_str().ok_or("expected a tag color")?;
            assert!(color.strip_prefix('#').is_some_and(|hex| {
                hex.len() == 6 && hex.bytes().all(|c| c.is_ascii_hexdigit())
            }));
        }
    }
    Ok(())
}
