use axum::{Json, Router, routing::post};
use serde_json::{Value, json};

use super::*;
use crate::notion::stub::{ID, QUERY, with_source};

fn page(id: &str) -> Value {
    json!({
        "object": "page", "id": id, "url": format!("https://app.notion.com/p/{id}"),
        "properties": {
            "Title": {"type": "title", "title": [{"plain_text":"  My "}, {"plain_text":"phrase "}]},
            "Text": {"type":"rich_text", "id":"a%2Fb", "rich_text":[
                {"type":"text", "text":{"content":"  It’s "}, "plain_text":"  It’s "},
                {"type":"text", "text":{"content":"here.\n"}, "plain_text":"here.\n"}
            ]}
        }
    })
}

async fn list(stub: Router) -> Result<Vec<EnglishPhrase>, NotionError> {
    with_source(stub, Some(ID), async |source| {
        NotionEnglishPhraseRepository(source).list().await
    })
    .await
}

#[tokio::test]
async fn reads_all_phrases_in_order_without_sorts_or_filters() -> Result<(), NotionError> {
    let stub = Router::new().route(
        QUERY,
        post(|Json(body): Json<Value>| async move {
            if body.get("start_cursor").is_none() {
                assert_eq!(body, json!({"page_size":100}));
                Json(json!({"results":[page("first")], "has_more":true, "next_cursor":"next/2"}))
            } else {
                assert_eq!(body, json!({"page_size":100, "start_cursor":"next/2"}));
                let mut empty = page("second");
                empty["properties"]["Title"]["title"] = json!([]);
                empty["properties"]["Text"]["rich_text"] = json!([]);
                Json(json!({"results":[empty], "has_more":false}))
            }
        }),
    );
    let phrases = list(stub).await?;
    let [first, second] = phrases.as_slice() else {
        panic!("expected both pages")
    };
    assert_eq!(first.id, "first");
    assert_eq!(first.url, "https://app.notion.com/p/first");
    assert_eq!(first.description, "  My phrase ");
    assert_eq!(first.text_property_id, "a%2Fb");
    assert_eq!(first.text[0].plain_text, "  It’s ");
    assert_eq!(first.text[1].plain_text, "here.\n");
    assert!(first.tts.is_none());
    assert_eq!(second.id, "second");
    assert!(second.description.is_empty() && second.text.is_empty());
    Ok(())
}

#[test]
fn accepts_url_or_first_supported_audio_file() -> Result<(), Box<dyn std::error::Error>> {
    let url = "https://example.com/audio.mp3?signature=abc%2Bdef";
    for (audio, expected) in [
        (json!({"type":"url", "url":url}), Some(url)),
        (
            json!({"type":"files", "files":[
                {"type":"file", "file":{"url":url}},
                {"type":"external", "external":{"url":"https://example.com/ignored"}}
            ]}),
            Some(url),
        ),
        (
            json!({"type":"files", "files":[
                {"type":"file_upload"}, {"type":"external", "external":{"url":url}}
            ]}),
            Some(url),
        ),
        (json!({"type":"url", "url":null}), None),
        (json!({"type":"files", "files":[]}), None),
    ] {
        let mut row = page("audio");
        row["properties"]["TTS"] = audio;
        let phrase = into_phrase(serde_json::from_value(row)?)?;
        assert_eq!(phrase.tts.as_deref(), expected);
    }
    Ok(())
}

#[tokio::test]
async fn rejects_the_entire_collection_for_invalid_pages() {
    let mut missing_title = page("bad");
    missing_title["properties"]
        .as_object_mut()
        .expect("properties")
        .remove("Title");
    let mut wrong_text = page("bad");
    wrong_text["properties"]["Text"] = json!({"type":"title", "title":[]});
    let mut wrong_audio = page("bad");
    wrong_audio["properties"]["TTS"] = json!({"type":"rich_text", "rich_text":[]});
    let mut invalid_url = page("bad");
    invalid_url["properties"]["TTS"] = json!({"type":"url", "url":"invalid"});
    let mut not_page = page("bad");
    not_page["object"] = json!("database");
    for invalid in [
        missing_title,
        wrong_text,
        wrong_audio,
        invalid_url,
        not_page,
    ] {
        let body = json!({"results":[page("valid"), invalid], "has_more":false});
        let stub = Router::new().route(QUERY, post(async move || Json(body)));
        assert!(list(stub).await.is_err());
    }
}
