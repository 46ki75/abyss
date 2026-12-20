//! Exercise the deployed Anki read path without creating or reviewing a card.

mod common;

use std::{collections::HashSet, time::Duration};

use common::{TestResult, get_json, get_json_with};
use reqwest::{Response, header::CACHE_CONTROL};
use serde_json::Value;

const ANKI: &str = "/api/rust/anki";

async fn private_json(response: Response) -> TestResult<Value> {
    assert!(
        response
            .headers()
            .get(CACHE_CONTROL)
            .is_some_and(|value| value == "private, no-store")
    );
    // Neither the body nor a deserialization error is safe to include in CI logs.
    Ok(response.json().await.map_err(|_| "invalid Anki JSON")?)
}

fn check_card(card: &Value) -> TestResult<&str> {
    let id = card["page_id"].as_str().ok_or("missing Anki page ID")?;
    assert!(id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'));
    assert!(card["is_due"].is_boolean() && card["is_review_required"].is_boolean());
    assert!(card["in_trash"] == false);
    assert!(card["ease_factor"].is_number() && card["repetition_count"].is_u64());
    assert!(
        card["next_review_at"]
            .as_str()
            .is_some_and(|date| date.ends_with('Z'))
    );
    Ok(id)
}

#[tokio::test]
#[ignore = "requires a running Abyss deployment with a nonempty Notion Anki test source"]
async fn rust_reads_the_entire_anki_queue_and_first_card() -> TestResult {
    let mut first = None;
    let mut cursors = HashSet::new();
    // Request a continuation for any test collection with at least two cards.
    let mut cursor: Option<String> = None;
    loop {
        let number = cursors.len() + 1;
        assert!(
            number <= 200,
            "Anki test collection exceeded the request budget"
        );
        let query = match &cursor {
            None => ("page_size", "1"),
            Some(value) => ("next_cursor", value.as_str()),
        };
        let response = get_json_with(ANKI, &[query], Duration::from_secs(22))
            .await
            .map_err(|err| format!("Anki queue page {number}: {err}"))?;
        let page = private_json(response).await?;
        let items = page["items"].as_array().ok_or("missing Anki items")?;
        assert!(items.len() <= if number == 1 { 1 } else { 100 });
        for card in items {
            let id = check_card(card)?;
            first.get_or_insert_with(|| id.to_owned());
        }
        let next = page.get("next_cursor").ok_or("missing Anki cursor field")?;
        if next.is_null() {
            break;
        }
        let next = next.as_str().ok_or("invalid Anki cursor")?;
        assert!(
            !next.is_empty() && cursors.insert(next.to_owned()),
            "empty or repeated Anki cursor"
        );
        cursor = Some(next.to_owned());
    }

    let id = first.ok_or("seed at least one Anki card in the test collection")?;
    if cursors.is_empty() {
        // Don't let a dropped next_cursor masquerade as a single-card source.
        let default = private_json(get_json(ANKI).await?).await?;
        assert!(
            default["items"]
                .as_array()
                .is_some_and(|items| items.len() == 1)
                && default["next_cursor"].is_null(),
            "missing Anki continuation"
        );
        println!("Single-card Anki source: live pagination not exercised. Seed a second card.");
    } else {
        println!("Anki queue: followed live pagination through the final page.");
    }
    let path = format!("{ANKI}/{id}");
    let card = private_json(get_json(&path).await?).await?;
    assert!(check_card(&card)? == id, "wrong Anki card returned");
    let response = get_json_with(&format!("{path}/blocks"), &[], Duration::from_secs(52)).await?;
    let blocks = private_json(response).await?;
    for name in ["front", "back", "explanation"] {
        let section = &blocks[name];
        let root = section["root"]
            .as_str()
            .ok_or("missing Anki section root")?;
        let column = &section["elements"][root];
        assert!(column["type"] == "Column" && column["children"].is_array());
    }
    Ok(())
}
