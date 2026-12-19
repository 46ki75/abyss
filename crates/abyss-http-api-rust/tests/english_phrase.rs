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
        common::offline_anki(),
    )
}

#[tokio::test]
async fn preserves_plain_text_and_formats_the_same_fragments_as_json_render() -> TestResult {
    let first = EnglishPhrase {
        id: "first".into(),
        description: "  My phrase ".into(),
        text_property_id: "a%2Fb".into(),
        text: serde_json::from_value(json!([
            {"type":"text", "text":{"content":"  It’s "}, "plain_text":"  It’s ",
                "annotations":{"bold":true,"code":true,"color":"blue"}},
            {"type":"text", "text":{"content":"linked"}, "plain_text":"linked", "href":"https://example.com"},
            {"type":"text", "text":{"content":"👍.\n"}, "plain_text":"👍.\n", "annotations":{"color":"yellow_background"}},
            {"type":"mention", "plain_text":":smile:", "mention":{"type":"custom_emoji",
                "custom_emoji":{"id":"emoji", "url":"https://example.com/smile", "name":"smile"}}},
            {"type":"mention", "mention":{"type":"page"}, "plain_text":" Notes", "href":"javascript:alert(1)"},
            {"type":"text", "text":{"content":" Email"}, "plain_text":" Email", "href":"mailto:user@example.com"},
            {"type":"text", "text":{"content":" Call"}, "plain_text":" Call", "href":"tel:+15550100"}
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
                "id":"first", "description":"  My phrase ", "text":"  It’s linked👍.\n:smile: Notes Email Call",
                "tts":"https://example.com/first.mp3", "url":"https://app.notion.com/p/phrase",
                "spec":{"root":"root", "elements":{
                    "root":{"type":"Column", "props":{}, "children":["first"]},
                    "first":{"type":"Paragraph", "props":{}, "children":[
                        "first::a%2Fb/0", "first::a%2Fb/1", "first::a%2Fb/2",
                        "first::a%2Fb/3", "first::a%2Fb/4", "first::a%2Fb/5", "first::a%2Fb/6"
                    ]},
                    "first::a%2Fb/0":{"type":"RichText", "props":{"text":"  It’s ",
                        "decoration":["bold","code"], "color":"var(--elmethis-color-notion-blue)"}},
                    "first::a%2Fb/1":{"type":"LinkText", "props":{"text":"linked", "href":"https://example.com"}},
                    "first::a%2Fb/2":{"type":"RichText", "props":{"text":"👍.\n",
                        "backgroundColor":"var(--elmethis-color-notion-yellow-surface)"}},
                    "first::a%2Fb/3":{"type":"Icon", "props":{"src":"https://example.com/smile", "alt":"smile"}},
                    "first::a%2Fb/4":{"type":"RichText", "props":{"text":" Notes"}},
                    "first::a%2Fb/5":{"type":"RichText", "props":{"text":" Email"}},
                    "first::a%2Fb/6":{"type":"RichText", "props":{"text":" Call"}}
                }}
            },
            {
                "id":"empty", "description":"", "text":"", "tts":null, "url":"https://www.notion.so/empty",
                "spec":{"root":"root", "elements":{
                    "root":{"type":"Column", "props":{}, "children":["empty"]},
                    "empty":{"type":"Paragraph", "props":{}, "children":[]}
                }}
            }
        ])
    );
    Ok(())
}

async fn math_phrase(runs: Value) -> TestResult<Value> {
    let phrase = EnglishPhrase {
        id: "math".into(),
        description: String::new(),
        text_property_id: "Text".into(),
        text: serde_json::from_value(runs)?,
        tts: None,
        url: "https://www.notion.so/math".into(),
    };
    let response = request(router(Some(vec![phrase])), "GET", PATH).await?;
    let [phrase]: [Value; 1] = serde_json::from_slice(response.body())?;
    Ok(phrase)
}

#[tokio::test]
async fn displays_equations_between_runs_without_nesting_blocks_in_a_paragraph() -> TestResult {
    let phrase = math_phrase(json!([
        {"type":"text", "text":{"content":"Un"}, "plain_text":"Un",
            "annotations":{"color":"yellow_background"}},
        {"type":"text", "text":{"content":"known "}, "plain_text":"known ",
            "annotations":{"bold":true,"color":"blue"}},
        {"type":"equation", "plain_text":"x²", "equation":{"expression":"x^2"}},
        {"type":"text", "text":{"content":" here"}, "plain_text":" here", "href":"/notes"},
        {"type":"text", "text":{"content":"."}, "plain_text":"."}
    ]))
    .await?;
    assert_eq!(phrase["text"], "Unknown x² here.");
    // The browser test renders this same spec with the Elmethis block registry.
    let spec: Value = serde_json::from_str(include_str!("fixtures/equation.json"))?;
    assert_eq!(phrase["spec"], spec);
    Ok(())
}

#[tokio::test]
async fn consecutive_equations_do_not_create_empty_paragraphs() -> TestResult {
    let phrase = math_phrase(json!([
        {"type":"equation", "plain_text":"x", "equation":{"expression":"x"}},
        {"type":"equation", "plain_text":"y", "equation":{"expression":"y"}}
    ]))
    .await?;
    let elements = &phrase["spec"]["elements"];
    assert_eq!(elements["math"]["type"], "Row");
    assert_eq!(
        elements["math"]["children"],
        json!(["math::Text/0", "math::Text/1"])
    );
    assert_eq!(elements.as_object().ok_or("missing elements")?.len(), 4);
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
