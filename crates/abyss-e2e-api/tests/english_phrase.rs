//! Verify the live phrase collection without depending on specific Notion records.

mod common;

use std::collections::HashSet;

use common::{TestResult, get_json};
use reqwest::{Url, header::CACHE_CONTROL};
use serde_json::{Value, json};

#[tokio::test]
#[ignore = "requires a running Abyss deployment with a Notion English phrase source"]
async fn rust_lists_english_phrases() -> TestResult {
    let response = get_json("/api/rust/english-phrase").await?;
    assert_eq!(response.headers()[CACHE_CONTROL], "private, no-store");

    // Keep private text and signed audio URLs out of errors and assertion diffs.
    let phrases = response
        .json::<Vec<Value>>()
        .await
        .map_err(|_| "expected a JSON array of English phrases")?;
    let mut ids = HashSet::new();
    for phrase in &phrases {
        let id = phrase["id"].as_str().ok_or("expected a phrase ID")?;
        assert!(
            !id.is_empty() && ids.insert(id),
            "empty or duplicate phrase ID"
        );
        assert!(phrase["description"].is_string());
        assert!(phrase["text"].is_string());
        let url = phrase["url"].as_str().ok_or("expected a Notion URL")?;
        assert!(Url::parse(url).is_ok_and(|url| url.scheme() == "https"));
        let audio = phrase.get("tts").ok_or("missing audio field")?;
        if !audio.is_null() {
            assert!(audio.as_str().is_some_and(|url| Url::parse(url).is_ok()));
        }
        check_surface(id, &phrase["surface"])?;
    }
    Ok(())
}

fn check_surface(id: &str, surface: &Value) -> TestResult {
    assert!(surface["root"] == "root");
    let components = surface["components"]
        .as_object()
        .ok_or("missing A2UI components")?;
    let root = components.get("root").ok_or("missing root column")?;
    assert!(root["id"] == "root" && root["component"] == "Column");
    assert!(
        root["children"] == json!([id]),
        "expected one phrase paragraph"
    );
    let paragraph = components.get(id).ok_or("missing phrase paragraph")?;
    assert!(paragraph["id"] == id && paragraph["component"] == "Paragraph");
    let children = paragraph["children"]
        .as_array()
        .ok_or("missing paragraph children")?;
    let mut seen = HashSet::new();
    for child in children {
        let key = child.as_str().ok_or("expected an inline component ID")?;
        assert!(
            !key.is_empty() && seen.insert(key),
            "empty or duplicate inline ID"
        );
        let item = components.get(key).ok_or("missing inline component")?;
        assert!(item["id"] == key, "mismatched inline component ID");
        match item["component"].as_str() {
            Some("RichText") => assert!(item["text"].is_string()),
            Some("LinkText") => assert!(item["text"].is_string() && item["href"].is_string()),
            Some("Icon") => assert!(item["src"].is_string() && item["alt"].is_string()),
            _ => return Err("unexpected inline component".into()),
        }
    }
    assert!(
        components.len() == children.len() + 2,
        "unreferenced A2UI components"
    );
    Ok(())
}
