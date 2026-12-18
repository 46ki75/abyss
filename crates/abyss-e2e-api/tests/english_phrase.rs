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
        assert!(phrase.get("surface").is_none());
        check_spec(id, &phrase["spec"])?;
    }
    Ok(())
}

fn check_spec(id: &str, spec: &Value) -> TestResult {
    let elements = spec["elements"]
        .as_object()
        .ok_or("missing JSON Render elements")?;
    let root_key = spec["root"].as_str().ok_or("missing root key")?;
    let root = elements.get(root_key).ok_or("missing root column")?;
    assert!(root["type"] == "Column" && root["props"].is_object());
    assert!(
        root["children"] == json!([id]),
        "expected one phrase container"
    );
    let body = elements.get(id).ok_or("missing phrase container")?;
    let mut seen = HashSet::from([root_key, id]);
    let mut paragraphs = Vec::new();
    if body["type"] == "Row" {
        let mut has_math = false;
        for block in children(body, elements, &mut seen)? {
            if block["type"] == "Katex" {
                assert!(block["props"]["expression"].is_string());
                has_math = true;
            } else {
                paragraphs.push(block);
            }
        }
        assert!(has_math, "expected display math in a row");
    } else {
        paragraphs.push(body);
    }
    for paragraph in paragraphs {
        assert!(paragraph["type"] == "Paragraph");
        for item in children(paragraph, elements, &mut seen)? {
            let props = &item["props"];
            match item["type"].as_str() {
                Some("RichText") => assert!(props["text"].is_string()),
                Some("LinkText") => assert!(props["text"].is_string() && props["href"].is_string()),
                Some("Icon") => assert!(props["src"].is_string() && props["alt"].is_string()),
                _ => return Err("unexpected inline element".into()),
            }
        }
    }
    assert!(
        elements.len() == seen.len(),
        "unreferenced JSON Render elements"
    );
    Ok(())
}

fn children<'a>(
    parent: &'a Value,
    elements: &'a serde_json::Map<String, Value>,
    seen: &mut HashSet<&'a str>,
) -> TestResult<Vec<&'a Value>> {
    assert!(parent["props"].is_object());
    let keys = parent["children"].as_array().ok_or("missing children")?;
    let mut items = Vec::with_capacity(keys.len());
    for child in keys {
        let key = child.as_str().ok_or("expected a child key")?;
        assert!(
            !key.is_empty() && seen.insert(key),
            "empty or duplicate child ID"
        );
        items.push(elements.get(key).ok_or("missing child element")?);
    }
    Ok(items)
}
