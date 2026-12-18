//! English phrase contract through the production HTTP stack.

mod common;

use abyss_http_api_rust::{app, english_phrase::EnglishPhrase, health::DefaultHealthRepository};
use axum::http::{StatusCode, header};
use common::{StubBookmarkRepository, StubEnglishPhraseRepository, TestResult, request};
use serde_json::{Value, json};

const PATH: &str = "/api/rust/english-phrase";

fn router(phrases: Option<Vec<EnglishPhrase>>) -> axum::Router {
    app(
        DefaultHealthRepository,
        StubBookmarkRepository(None),
        StubEnglishPhraseRepository(phrases),
    )
}

#[tokio::test]
async fn preserves_plain_text_and_formats_the_same_fragments_as_a2ui() -> TestResult {
    let first = EnglishPhrase {
        id: "first".into(),
        description: "  My phrase ".into(),
        text_property_id: "a%2Fb".into(),
        text: serde_json::from_value(json!([
            {"type":"text", "plain_text":"  It’s ", "annotations":{"bold":true,"code":true,"color":"blue"}},
            {"type":"text", "plain_text":"linked", "href":"https://example.com", "annotations":{"italic":true}},
            {"type":"text", "plain_text":"👍.\n"},
            {"type":"equation", "plain_text":"x²", "equation":{"expression":"x^2"}},
            {"type":"mention", "plain_text":":smile:", "mention":{"type":"custom_emoji",
                "custom_emoji":{"url":"https://example.com/smile", "name":"smile"}}}
        ]))?,
        tts: Some("https://example.com/first.mp3".into()),
        url: "https://app.notion.com/p/phrase".into(),
    };
    let empty = EnglishPhrase {
        id: "empty".into(),
        description: String::new(),
        text_property_id: "Text".into(),
        text: vec![],
        tts: None,
        url: "https://www.notion.so/empty".into(),
    };
    let response = request(router(Some(vec![first, empty])), "GET", PATH).await?;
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
                "id":"first", "description":"  My phrase ", "text":"  It’s linked👍.\nx²:smile:",
                "tts":"https://example.com/first.mp3", "url":"https://app.notion.com/p/phrase",
                "surface":{"root":"root", "components":{
                    "root":{"id":"root", "component":"Column", "children":["first"]},
                    "first":{"id":"first", "component":"Paragraph", "children":[
                        "first::a%2Fb/0", "first::a%2Fb/1", "first::a%2Fb/2", "first::a%2Fb/3", "first::a%2Fb/4"
                    ]},
                    "first::a%2Fb/0":{"id":"first::a%2Fb/0", "component":"RichText", "text":"  It’s ",
                        "decoration":["bold","code"], "color":"#6987b8"},
                    "first::a%2Fb/1":{"id":"first::a%2Fb/1", "component":"LinkText", "text":"linked", "href":"https://example.com"},
                    "first::a%2Fb/2":{"id":"first::a%2Fb/2", "component":"RichText", "text":"👍.\n"},
                    "first::a%2Fb/3":{"id":"first::a%2Fb/3", "component":"RichText", "text":"x^2", "decoration":["katex"]},
                    "first::a%2Fb/4":{"id":"first::a%2Fb/4", "component":"Icon", "src":"https://example.com/smile", "alt":"smile"}
                }}
            },
            {
                "id":"empty", "description":"", "text":"", "tts":null, "url":"https://www.notion.so/empty",
                "surface":{"root":"root", "components":{
                    "root":{"id":"root", "component":"Column", "children":["empty"]},
                    "empty":{"id":"empty", "component":"Paragraph", "children":[]}
                }}
            }
        ])
    );
    Ok(())
}

#[tokio::test]
async fn distinguishes_empty_sources_from_failures_and_rejects_writes() -> TestResult {
    let empty = request(router(Some(vec![])), "GET", PATH).await?;
    assert_eq!(empty.status(), StatusCode::OK);
    assert_eq!(empty.body().as_ref(), b"[]");
    let unavailable = request(router(None), "GET", PATH).await?;
    assert_eq!(unavailable.status(), StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(
        unavailable.headers()[header::CACHE_CONTROL],
        "private, no-store"
    );
    assert_eq!(
        serde_json::from_slice::<Value>(unavailable.body())?,
        json!({"error":"Internal Server Error"})
    );
    let write = request(router(None), "POST", PATH).await?;
    assert_eq!(write.status(), StatusCode::METHOD_NOT_ALLOWED);
    Ok(())
}
