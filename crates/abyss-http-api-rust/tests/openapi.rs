//! Check the serialized OpenAPI contract against the Axum routes it describes.

mod common;

use abyss_http_api_rust::{app_with_openapi, health::DefaultHealthRepository};
use common::{StubBookmarkRepository, StubEnglishPhraseRepository, TestResult, request};
use serde_json::{Value, json};

fn offline_app() -> (axum::Router, utoipa::openapi::OpenApi) {
    app_with_openapi(
        DefaultHealthRepository,
        StubBookmarkRepository(None),
        StubEnglishPhraseRepository(None),
    )
}

#[tokio::test]
async fn documents_the_rust_routes_and_their_json_responses() -> TestResult {
    let (router, api) = offline_app();
    let spec = serde_json::to_value(api)?;
    assert_eq!(spec["openapi"], "3.1.0");
    assert_eq!(spec["info"]["title"], "Abyss Rust API");
    assert_eq!(spec["info"]["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(
        spec["info"]["license"]["identifier"],
        env!("CARGO_PKG_LICENSE")
    );

    let paths = &spec["paths"];
    for (path, operation, schema) in [
        ("/api/rust/health", "get_health", "HealthResponse"),
        ("/api/rust/readyz", "get_readiness", "ReadinessResponse"),
        ("/api/rust/bookmark", "list_bookmarks", "ErrorResponse"),
        (
            "/api/rust/english-phrase",
            "list_english_phrases",
            "ErrorResponse",
        ),
    ] {
        let get = &paths[path]["get"];
        assert_eq!(get["operationId"], operation);
        let response = request(router.clone(), "GET", path).await?;
        let documented =
            &get["responses"][response.status().as_str()]["content"]["application/json"];
        assert_eq!(
            documented["example"],
            serde_json::from_slice::<Value>(response.body())?
        );
        assert_eq!(
            documented["schema"]["$ref"],
            format!("#/components/schemas/{schema}")
        );
        assert!(spec["components"]["schemas"][schema].is_object());
    }
    let unavailable =
        &paths["/api/rust/readyz"]["get"]["responses"]["503"]["content"]["application/json"];
    assert_eq!(
        unavailable["schema"]["$ref"],
        "#/components/schemas/ReadinessResponse"
    );
    assert_eq!(unavailable["example"]["status"], "not_ready");
    Ok(())
}

#[test]
fn english_phrases_include_formatted_text_and_nullable_audio() -> TestResult {
    let (_, api) = offline_app();
    let spec = serde_json::to_value(api)?;
    let responses = &spec["paths"]["/api/rust/english-phrase"]["get"]["responses"];
    for status in ["200", "500"] {
        assert_eq!(
            responses[status]["headers"]["Cache-Control"]["description"],
            "private, no-store"
        );
    }
    let list = &responses["200"]["content"]["application/json"]["schema"];
    assert_eq!(list["type"], "array");
    assert_eq!(
        list["items"]["$ref"],
        "#/components/schemas/EnglishPhraseResponse"
    );
    let schemas = &spec["components"]["schemas"];
    let phrase = &schemas["EnglishPhraseResponse"];
    let required = phrase["required"]
        .as_array()
        .ok_or("missing required fields")?;
    for field in ["id", "description", "text", "tts", "surface", "url"] {
        assert!(
            required.contains(&json!(field)),
            "{field} should be required"
        );
    }
    assert_eq!(
        phrase["properties"]["tts"]["type"],
        json!(["string", "null"])
    );
    assert_eq!(
        phrase["properties"]["surface"]["$ref"],
        "#/components/schemas/PhraseSurface"
    );
    let components = &schemas["PhraseSurface"]["properties"]["components"];
    assert_eq!(
        components["additionalProperties"]["$ref"],
        "#/components/schemas/PhraseComponent"
    );
    Ok(())
}

#[test]
fn bookmarks_require_even_the_nullable_fields() -> TestResult {
    let (_, api) = offline_app();
    let spec = serde_json::to_value(api)?;
    let responses = &spec["paths"]["/api/rust/bookmark"]["get"]["responses"];
    for status in ["200", "500"] {
        assert_eq!(
            responses[status]["headers"]["Cache-Control"]["description"],
            "private, no-store"
        );
    }
    let list = &responses["200"]["content"]["application/json"]["schema"];
    assert_eq!(list["type"], "array");
    assert_eq!(
        list["items"]["$ref"],
        "#/components/schemas/BookmarkResponse"
    );

    let schemas = &spec["components"]["schemas"];
    let bookmark = &schemas["BookmarkResponse"];
    let required = bookmark["required"]
        .as_array()
        .ok_or("missing required fields")?;
    for field in [
        "id",
        "name",
        "url",
        "favicon",
        "tag",
        "nsfw",
        "favorite",
        "notion_url",
    ] {
        assert!(
            required.contains(&json!(field)),
            "{field} should be required"
        );
    }
    let properties = &bookmark["properties"];
    assert_eq!(properties["favicon"]["type"], json!(["string", "null"]));
    assert_eq!(
        properties["tag"]["oneOf"],
        json!([
            {"$ref": "#/components/schemas/TagResponse"}, {"type": "null"}
        ])
    );
    assert!(schemas["TagResponse"].is_object());
    Ok(())
}
