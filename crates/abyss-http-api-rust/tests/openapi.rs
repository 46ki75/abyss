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
        common::offline_anki(),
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
        ("/api/rust/anki", "list_anki", "ErrorResponse"),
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
fn anki_exposes_json_render_and_rating_only_scheduling() -> TestResult {
    let (_, api) = offline_app();
    let spec = serde_json::to_value(api)?;
    for (suffix, method, operation, response) in [
        ("", "get", "list_anki", "AnkiPage"),
        ("", "post", "create_anki", "AnkiResponse"),
        ("/{page_id}", "get", "get_anki", "AnkiResponse"),
        ("/{page_id}", "patch", "update_anki", "AnkiResponse"),
        ("/{page_id}/blocks", "get", "anki_blocks", "AnkiBlocks"),
        ("/{page_id}/reviews", "post", "review_anki", "AnkiResponse"),
    ] {
        let action = &spec["paths"][format!("/api/rust/anki{suffix}")][method];
        assert_eq!(action["operationId"], operation);
        let status = if operation == "create_anki" {
            "201"
        } else {
            "200"
        };
        let success = &action["responses"][status];
        assert_eq!(
            success["headers"]["Cache-Control"]["description"],
            "private, no-store"
        );
        assert_eq!(
            success["content"]["application/json"]["schema"]["$ref"],
            format!("#/components/schemas/{response}")
        );
        if !suffix.is_empty() {
            assert_eq!(action["parameters"][0]["name"], "page_id");
            assert!(action["responses"]["404"].is_object());
        }
    }
    let schemas = &spec["components"]["schemas"];
    let count = &schemas["AnkiResponse"]["properties"]["repetition_count"];
    assert_eq!(count["format"], "int64");
    assert_eq!(count["minimum"], 0);
    assert_eq!(count["maximum"], u32::MAX);
    let incomplete = &spec["paths"]["/api/rust/anki"]["get"]["responses"]["502"];
    assert_eq!(
        incomplete["content"]["application/json"]["schema"]["$ref"],
        "#/components/schemas/ErrorResponse"
    );
    for (name, fields) in [
        ("CreateAnkiRequest", vec!["title"]),
        ("ReviewAnkiRequest", vec!["rating"]),
    ] {
        let schema = &schemas[name];
        assert_eq!(schema["additionalProperties"], false);
        let keys = schema["properties"]
            .as_object()
            .ok_or("missing input schema")?
            .keys()
            .collect::<Vec<_>>();
        assert_eq!(keys, fields);
    }
    let alternatives = schemas["UpdateAnkiRequest"]["anyOf"]
        .as_array()
        .ok_or("at least one non-null flag must be required")?;
    assert_eq!(alternatives.len(), 2);
    for flag in ["is_review_required", "in_trash"] {
        let branch = alternatives
            .iter()
            .find(|variant| variant["required"] == json!([flag]))
            .ok_or("missing flag")?;
        assert_eq!(branch["properties"][flag]["type"], "boolean");
        assert_eq!(
            branch["properties"]
                .as_object()
                .ok_or("flag properties")?
                .len(),
            2
        );
        assert_eq!(branch["additionalProperties"], false);
    }
    let review = &schemas["ReviewAnkiRequest"];
    assert_eq!(review["required"], json!(["rating"]));
    assert_eq!(review["properties"]["rating"]["minimum"], 0);
    assert_eq!(review["properties"]["rating"]["maximum"], 5);
    for section in ["front", "back", "explanation"] {
        assert_eq!(
            schemas["AnkiBlocks"]["properties"][section]["$ref"],
            "#/components/schemas/AnkiSpec"
        );
    }
    assert_eq!(
        schemas["AnkiSpec"]["properties"]["elements"]["additionalProperties"]["$ref"],
        "#/components/schemas/AnkiElement"
    );
    // An untyped object without additionalProperties generates Record<string, never>.
    assert_eq!(
        schemas["AnkiElement"]["properties"]["props"]["additionalProperties"],
        true
    );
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
    for field in ["id", "description", "text", "tts", "spec", "url"] {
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
        phrase["properties"]["spec"]["$ref"],
        "#/components/schemas/PhraseSpec"
    );
    assert!(phrase["properties"].get("surface").is_none());
    let properties = &schemas["PhraseSpec"]["properties"];
    assert_eq!(properties["root"]["type"], "string");
    assert_eq!(
        properties["elements"]["additionalProperties"]["$ref"],
        "#/components/schemas/PhraseElement"
    );
    Ok(())
}

#[test]
fn phrase_elements_require_their_own_props_or_children() -> TestResult {
    let (_, api) = offline_app();
    let spec = serde_json::to_value(api)?;
    let variants = spec["components"]["schemas"]["PhraseElement"]["oneOf"]
        .as_array()
        .ok_or("expected a discriminated element union")?;
    assert_eq!(variants.len(), 7);
    for (name, fields) in [
        ("Column", &[][..]),
        ("Paragraph", &[]),
        ("Row", &[]),
        ("RichText", &["text"]),
        ("LinkText", &["text", "href"]),
        ("Icon", &["src", "alt"]),
        ("Katex", &["expression"]),
    ] {
        let variant = variants
            .iter()
            .find(|variant| variant["properties"]["type"]["enum"] == json!([name]))
            .ok_or_else(|| format!("missing {name} schema"))?;
        let properties = &variant["properties"];
        let required = variant["required"]
            .as_array()
            .ok_or("missing required fields")?;
        assert!(required.contains(&json!("type")) && required.contains(&json!("props")));
        if fields.is_empty() {
            assert!(required.contains(&json!("children")));
            assert_eq!(properties["children"]["items"]["type"], "string");
        } else {
            assert!(properties.get("children").is_none());
            let props = &properties["props"];
            assert_eq!(props["required"], json!(fields));
            for field in fields {
                assert_eq!(props["properties"][field]["type"], "string");
            }
        }
    }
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
