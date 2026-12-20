use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering},
};

use axum::{
    Json, Router,
    extract::Query,
    http::{HeaderMap, StatusCode, header},
    routing::{get, post},
};
use reqwest::Client;
use tokio::net::TcpListener;

use super::*;
use crate::notion::stub::{ID, QUERY, with_source};

const CARD: &str = "00000000-0000-0000-0000-000000000002";
const PAGE_PATH: &str = "/v1/pages/00000000-0000-0000-0000-000000000002";
const NESTED: &str = "00000000-0000-0000-0000-000000000003";

fn page() -> Value {
    json!({
        "object":"page", "id":CARD, "url":format!("https://www.notion.so/{CARD}"), "in_trash":false,
        "created_time":"2026-01-02T03:04:05.000Z", "last_edited_time":"2026-02-01T00:00:00.000Z",
        "parent":{"type":"data_source_id", "data_source_id":ID.replace('-', "")},
        "properties":{
            "title":{"type":"title", "title":[{"plain_text":"  One "},{"plain_text":"card "}]},
            "description":{"type":"rich_text", "rich_text":[{"plain_text":"  "}]},
            "easeFactor":{"type":"number", "number":2.5},
            "repetitionCount":{"type":"number", "number":1},
            "nextReviewAt":{"type":"date", "date":{"start":"2000-01-01"}},
            "tags":{"type":"multi_select", "multi_select":[{"id":"test", "name":"Example", "color":"gray"}]},
            "isReviewRequired":{"type":"checkbox", "checkbox":true}
        }
    })
}

fn unscheduled_page() -> Value {
    let mut row = page();
    let props = &mut row["properties"];
    props["nextReviewAt"]["date"] = Value::Null;
    props["easeFactor"]["number"] = Value::Null;
    props["repetitionCount"]["number"] = Value::Null;
    row
}

struct TestApi {
    url: String,
    client: Client,
}

impl TestApi {
    async fn request(
        &self,
        method: Method,
        suffix: &str,
        body: Value,
        status: u16,
    ) -> Result<Value, NotionError> {
        let url = format!("{}{suffix}", self.url);
        let mut request = self.client.request(method, url);
        if !body.is_null() {
            request = request.json(&body);
        }
        let response = request.send().await?;
        assert_eq!(response.status(), status, "{suffix}");
        assert_eq!(
            response.headers()[header::CACHE_CONTROL],
            "private, no-store"
        );
        assert_eq!(response.headers()[header::CONTENT_TYPE], "application/json");
        Ok(response.json().await?)
    }
}

// Exercise real extractors, serialization, repository requests and responses on loopback.
async fn with_api(
    stub: Router,
    run: impl AsyncFnOnce(TestApi) -> Result<(), NotionError>,
) -> Result<(), NotionError> {
    with_source(stub, Some(ID), async |source| {
        let (router, _) = crate::anki::router(NotionAnkiRepository(source)).split_for_parts();
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind API");
        let api = TestApi {
            url: format!(
                "http://{}/anki",
                listener.local_addr().expect("API address")
            ),
            client: Client::new(),
        };
        tokio::select! {
            result = axum::serve(listener, router) => panic!("API stopped early: {result:?}"),
            result = run(api) => result,
        }
    })
    .await
}

#[test]
fn anki_uses_the_shared_token_and_its_own_source() -> Result<(), Box<dyn std::error::Error>> {
    // Exercise from_env without mutating the environment of other tests.
    let Ok(expected) = std::env::var("ABYSS_TEST_ANKI_ENV") else {
        let mut child = std::process::Command::new(std::env::current_exe()?);
        child.env_clear();
        // Otherwise an instrumented child writes its profile into the source tree.
        if let Some(path) = std::env::var_os("LLVM_PROFILE_FILE") {
            child.env("LLVM_PROFILE_FILE", path);
        }
        child
            .arg("anki_uses_the_shared_token_and_its_own_source")
            .env("ABYSS_TEST_ANKI_ENV", "shared")
            .env("NOTION_TOKEN", "test-token")
            .env("NOTION_ANKI_DATA_SOURCE_ID", ID);
        assert!(child.status()?.success(), "shared token alone");

        // A stale deployment setting must neither override nor replace the shared token.
        child.env("NOTION_ANKI_TOKEN", "retired-token");
        assert!(child.status()?.success(), "conflicting tokens");
        child
            .env_remove("NOTION_TOKEN")
            .env("ABYSS_TEST_ANKI_ENV", "missing");
        assert!(child.status()?.success(), "retired token alone");
        return Ok(());
    };

    let repository = NotionAnkiRepository::from_env()?;
    assert!(repository.source_id()? == Uuid::parse_str(ID)?);
    let request = repository.0.request(Method::POST, "pages");
    if expected == "missing" {
        assert!(matches!(request, Err(NotionError::MissingToken)));
    } else {
        assert!(request?.build()?.headers()[header::AUTHORIZATION] == "Bearer test-token");
    }
    Ok(())
}

#[tokio::test]
async fn paginates_in_due_order_and_returns_normalized_metadata() -> Result<(), NotionError> {
    let stub = Router::new()
        .route(
            QUERY,
            post(|headers: HeaderMap, Json(body): Json<Value>| async move {
                assert_eq!(headers[header::AUTHORIZATION], "Bearer test-token");
                assert_eq!(headers["notion-version"], "2026-03-11");
                assert_eq!(
                    body["sorts"],
                    json!([{"property":"nextReviewAt", "direction":"ascending"}])
                );
                if body.get("start_cursor").is_some() {
                    assert_eq!(body["start_cursor"], "next/+==");
                    assert_eq!(body["page_size"], 2);
                    Json(json!({"results":[], "has_more":false}))
                } else {
                    assert_eq!(body["page_size"], 100);
                    Json(json!({"results":[page()], "has_more":true, "next_cursor":"next/+=="}))
                }
            }),
        )
        .route(
            PAGE_PATH,
            get(async || {
                let mut row = page();
                row["properties"]["nextReviewAt"]["date"]["start"] =
                    json!("2999-01-02T05:00:00+05:00");
                Json(row)
            }),
        );
    with_api(stub, async |api| {
        let first = api.request(Method::GET, "", Value::Null, 200).await?;
        assert_eq!(first["next_cursor"], "next/+==");
        assert_eq!(first["items"], json!([{
            "page_id":CARD, "title":"One card", "description":null, "url":format!("https://www.notion.so/{CARD}"),
            "tags":[{"id":"test", "name":"Example", "color":"#59b57c"}],
            "ease_factor":2.5, "repetition_count":1, "next_review_at":"2000-01-01T00:00:00.000Z",
            "is_due":true, "is_review_required":true, "in_trash":false,
            "created_at":"2026-01-02T03:04:05.000Z", "updated_at":"2026-02-01T00:00:00.000Z"
        }]));
        let last = api.request(Method::GET, "?page_size=2&next_cursor=next%2F%2B%3D%3D", Value::Null, 200).await?;
        assert_eq!(last, json!({"items":[], "next_cursor":null}));
        let card = api.request(Method::GET, &format!("/{CARD}"), Value::Null, 200).await?;
        assert_eq!(card["is_due"], false);
        assert_eq!(card["next_review_at"], "2999-01-02T00:00:00.000Z");
        Ok(())
    }).await
}

#[tokio::test]
async fn keeps_cards_with_blank_schedules_on_page_eleven() -> Result<(), NotionError> {
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let stub = Router::new().route(
        QUERY,
        post(move |Json(body): Json<Value>| {
            let index = count.fetch_add(1, Ordering::Relaxed);
            async move {
                let cursor = |n| format!("s:synthetic:{}:{}+/=&", n * 100, "x".repeat(480));
                assert_eq!(body["page_size"], 100);
                if index > 0 {
                    assert_eq!(body["start_cursor"], cursor(index));
                }
                let mut rows = if index < 10 {
                    vec![page(); 100]
                } else {
                    let mut no_date = page();
                    no_date["properties"]["nextReviewAt"]["date"] = Value::Null;
                    no_date["properties"]["easeFactor"]["number"] = json!(2.1);
                    vec![no_date, unscheduled_page()]
                };
                for (i, row) in rows.iter_mut().enumerate() {
                    row["id"] = json!(Uuid::from_u128((index * 100 + i + 1) as u128));
                }
                Json(json!({
                    "results": rows,
                    "has_more": index < 10,
                    "next_cursor": (index < 10).then(|| cursor(index + 1)),
                }))
            }
        }),
    );
    with_api(stub, async |api| {
        let mut suffix = String::new();
        let mut total = 0;
        for number in 1..=11 {
            let data = api.request(Method::GET, &suffix, Value::Null, 200).await?;
            total += data["items"].as_array().expect("queue items").len();
            if number == 11 {
                assert_eq!(data.get("next_cursor"), Some(&Value::Null));
                let items = &data["items"];
                assert_eq!(items[0]["ease_factor"], 2.1);
                assert_eq!(items[0]["repetition_count"], 1);
                assert_eq!(items[1]["ease_factor"], 2.5);
                assert_eq!(items[1]["repetition_count"], 0);
                for i in 0..2 {
                    assert_eq!(items[i]["is_due"], true);
                    assert_eq!(
                        items[i]["page_id"],
                        json!(Uuid::from_u128(1001 + i as u128))
                    );
                }
                break;
            }
            let mut url = Url::parse(&api.url).expect("API URL");
            url.query_pairs_mut()
                .append_pair("next_cursor", data["next_cursor"].as_str().expect("cursor"));
            suffix = format!("?{}", url.query().expect("query"));
        }
        assert_eq!(total, 1002);
        assert_eq!(calls.load(Ordering::Relaxed), 11);
        Ok(())
    })
    .await
}

#[tokio::test]
async fn recovers_a_transient_continuation_without_restarting_or_skipping()
-> Result<(), NotionError> {
    for (status, after, expected_calls) in [
        (500, "0", 2),
        (502, "0", 2),
        (503, "0", 2),
        (504, "0", 2),
        (529, "0", 2),
        (429, "30", 1),
        (503, "invalid", 1),
        (400, "0", 1),
    ] {
        let calls = Arc::new(AtomicUsize::new(0));
        let count = calls.clone();
        let stub = Router::new().route(
            QUERY,
            post(move |Json(body): Json<Value>| {
                let attempt = count.fetch_add(1, Ordering::Relaxed);
                async move {
                    assert_eq!(body["start_cursor"], "next/+=");
                    assert_eq!(body["page_size"], 100);
                    assert!(attempt < 2);
                    // A persistent 500 still fails the queue after one retry.
                    let (status, body) = if attempt == 0 || status == 500 {
                        (
                            StatusCode::from_u16(status).expect("valid status"),
                            json!({"message":"private"}),
                        )
                    } else {
                        (
                            StatusCode::OK,
                            json!({"results":[page()], "has_more":false}),
                        )
                    };
                    (status, [(header::RETRY_AFTER, after)], Json(body))
                }
            }),
        );
        with_api(stub, async |api| {
            let recovers = expected_calls == 2 && status != 500;
            let data = api
                .request(
                    Method::GET,
                    "?next_cursor=next%2F%2B%3D",
                    Value::Null,
                    if recovers { 200 } else { 500 },
                )
                .await?;
            if recovers {
                assert_eq!(data["items"][0]["page_id"], CARD);
            }
            assert_eq!(calls.load(Ordering::Relaxed), expected_calls);
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[tokio::test]
async fn classifies_failed_continuations_without_disclosing_notion_data() -> Result<(), NotionError>
{
    use crate::{anki::use_case::Anki, logging::Failure};
    use axum::response::IntoResponse;

    let mut invalid = page();
    invalid["properties"]["nextReviewAt"]["date"]["start"] = json!("not a date");
    let mut malformed = page();
    malformed["properties"]["description"] = Value::Null;
    for (status, body, kind, upstream) in [
        (
            StatusCode::OK,
            json!({"results":[page(), invalid],"has_more":false}),
            "anki.review_date",
            None,
        ),
        (
            StatusCode::OK,
            json!({"results":[malformed],"has_more":false}),
            "anki.card_metadata",
            None,
        ),
        (
            StatusCode::OK,
            json!({"results":[],"has_more":true,"next_cursor":"private-cursor"}),
            "anki.invalid_response",
            None,
        ),
        (
            StatusCode::OK,
            json!({"unexpected":"private-data"}),
            "anki.decode",
            None,
        ),
        (
            StatusCode::BAD_REQUEST,
            json!({"message":"private-error"}),
            "anki.upstream",
            Some(400),
        ),
    ] {
        let stub = Router::new().route(QUERY, post(async move || (status, Json(body))));
        with_source(stub, Some(ID), async |source| {
            let anki = Anki {
                repository: NotionAnkiRepository(source),
            };
            let Err(error) = anki.list(100, Some("private-cursor")).await else {
                panic!("must not publish a partial queue");
            };
            let response = error.into_response();
            let failure = response
                .extensions()
                .get::<Failure>()
                .expect("log category");
            assert_eq!((failure.kind, failure.upstream_status), (kind, upstream));
            assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
            let bytes = axum::body::to_bytes(response.into_body(), 100)
                .await
                .expect("small error");
            assert_eq!(bytes, r#"{"error":"Internal Server Error"}"#);
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[tokio::test]
async fn distinguishes_a_capped_query_from_an_empty_or_complete_queue() -> Result<(), NotionError> {
    for more in [true, false] {
        let stub = Router::new().route(QUERY, post(async move || Json(json!({
            "results":[page()], "has_more":more, "next_cursor":more.then_some("more"),
            "request_status":{"type":"incomplete", "incomplete_reason":"query_result_limit_reached"}
        }))));
        with_api(stub, async |api| {
            let body = api.request(Method::GET, "", Value::Null, 502).await?;
            assert_eq!(body, json!({"error":"Incomplete Anki query"}));
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[test]
fn trims_metadata_like_the_original_javascript_api() -> Result<(), NotionError> {
    let mut row = page();
    row["properties"]["title"]["title"] = json!([{"plain_text":"\u{feff}Card\u{85}"}]);
    row["properties"]["description"]["rich_text"] = json!([{"plain_text":" \u{feff}"}]);
    let card = serde_json::from_value::<Page>(row)
        .expect("valid page")
        .into_card(
            ID.parse().expect("source ID"),
            None,
            SchedulePolicy::AllowBlanks,
        )?;
    assert_eq!(card.title.as_deref(), Some("Card\u{85}"));
    assert_eq!(card.description, None);
    Ok(())
}

#[tokio::test]
async fn normalizes_named_notion_time_zones_in_the_queue() -> Result<(), NotionError> {
    let stub = Router::new().route(
        QUERY,
        post(async || {
            let zoned = |id: &str, start: &str| {
                let mut row = page();
                row["id"] = json!(id);
                row["properties"]["nextReviewAt"]["date"] = json!({
                    "start": start, "time_zone":"America/Los_Angeles", "end":null
                });
                row
            };
            Json(json!({"results":[
                zoned(CARD, "2025-01-15T09:00:00"),
                zoned(NESTED, "2025-09-15T09:00:00.123")
            ], "has_more":false}))
        }),
    );
    with_api(stub, async |api| {
        let page = api.request(Method::GET, "", Value::Null, 200).await?;
        assert_eq!(
            page["items"][0]["next_review_at"],
            "2025-01-15T17:00:00.000Z"
        );
        assert_eq!(
            page["items"][1]["next_review_at"],
            "2025-09-15T16:00:00.123Z"
        );
        Ok(())
    })
    .await
}

#[test]
fn resolves_clock_changes_in_the_stored_zone_not_the_host_zone() -> Result<(), jiff::Error> {
    for (zone, start, expected) in [
        (
            "America/Los_Angeles",
            "2025-03-09T02:30",
            "2025-03-09T10:30:00Z",
        ),
        (
            "America/Los_Angeles",
            "2025-11-02T01:30:00",
            "2025-11-02T08:30:00Z",
        ),
        // British Columbia ended seasonal clock changes in 2026.
        (
            "America/Vancouver",
            "2026-12-01T09:00:00",
            "2026-12-01T16:00:00Z",
        ),
    ] {
        let date = Date {
            start: start.into(),
            time_zone: Some(zone.into()),
        };
        assert_eq!(date.due_at()?, expected.parse::<Timestamp>()?);
    }
    Ok(())
}

#[tokio::test]
async fn creates_a_due_card_with_the_original_template() -> Result<(), NotionError> {
    let stub = Router::new().route(
        "/v1/pages",
        post(|Json(body): Json<Value>| async move {
            assert_eq!(
                body["parent"],
                json!({"type":"data_source_id", "data_source_id":ID})
            );
            let props = &body["properties"];
            assert_eq!(props["title"]["title"][0]["text"]["content"], "No Title");
            assert_eq!(props["easeFactor"]["number"], 2.5);
            assert_eq!(props["repetitionCount"]["number"], 0);
            assert_eq!(body["children"].as_array().expect("array").len(), 6);
            for (i, marker) in ["front", "back", "explanation"].iter().enumerate() {
                assert_eq!(
                    body["children"][2 * i]["heading_1"]["rich_text"][0]["text"]["content"],
                    *marker
                );
                assert_eq!(
                    body["children"][2 * i + 1]["paragraph"]["rich_text"],
                    json!([])
                );
            }
            let mut saved = page();
            saved["properties"]["nextReviewAt"]["date"] = props["nextReviewAt"]["date"].clone();
            saved["properties"]["repetitionCount"]["number"] = json!(0);
            Json(saved)
        }),
    );
    with_api(stub, async |api| {
        let start = Timestamp::now().as_millisecond();
        let created = api.request(Method::POST, "", json!({}), 201).await?;
        let due = created["next_review_at"]
            .as_str()
            .expect("timestamp")
            .parse::<Timestamp>()
            .expect("RFC 3339");
        assert!(due.as_millisecond() >= start);
        assert_eq!(created["is_due"], true);
        assert_eq!(created["repetition_count"], 0);
        Ok(())
    })
    .await
}

#[tokio::test]
async fn grades_from_the_stored_state_and_returns_only_the_confirmed_write()
-> Result<(), NotionError> {
    let stub = Router::new().route(PAGE_PATH, get(async || Json(page())).patch(|Json(body): Json<Value>| async move {
        let due = &body["properties"]["nextReviewAt"]["date"]["start"];
        assert_eq!(body, json!({"properties":{
            "easeFactor":{"number":2.5}, "repetitionCount":{"number":2}, "nextReviewAt":{"date":{"start":due}}
        }}));
        let mut saved = page();
        saved["properties"]["nextReviewAt"]["date"]["start"] = due.clone();
        saved["properties"]["repetitionCount"]["number"] = json!(2);
        saved["last_edited_time"] = json!("2026-03-02T12:00:00Z");
        Json(saved)
    }));
    with_api(stub, async |api| {
        let before = Timestamp::now().as_millisecond();
        let result = api
            .request(
                Method::POST,
                &format!("/{CARD}/reviews"),
                json!({"rating":4}),
                200,
            )
            .await?;
        let after = Timestamp::now().as_millisecond();
        let due = result["next_review_at"]
            .as_str()
            .expect("timestamp")
            .parse::<Timestamp>()
            .expect("RFC 3339");
        // 2.5² × 1.5 days = 225 hours.
        assert!((before..=after).contains(&(due.as_millisecond() - 225 * 3_600_000)));
        assert_eq!(result["repetition_count"], 2);
        assert_eq!(result["is_due"], false);
        assert_eq!(result["is_review_required"], true);
        assert_eq!(result["updated_at"], "2026-03-02T12:00:00Z");
        Ok(())
    })
    .await
}

#[tokio::test]
async fn blank_schedule_numbers_do_not_reset_other_values() -> Result<(), NotionError> {
    for (ease, count, expected_ease, expected_count) in [
        (Value::Null, json!(7), 2.5, 7),
        (json!(1.8), Value::Null, 1.8, 0),
    ] {
        let mut row = page();
        row["properties"]["easeFactor"]["number"] = ease;
        row["properties"]["repetitionCount"]["number"] = count;
        row["properties"]["nextReviewAt"]["date"]["start"] = json!("2999-01-02");
        let stub = Router::new().route(PAGE_PATH, get(async move || Json(row)));
        with_api(stub, async |api| {
            let card = api
                .request(Method::GET, &format!("/{CARD}"), Value::Null, 200)
                .await?;
            assert_eq!(card["ease_factor"], expected_ease);
            assert_eq!(card["repetition_count"], expected_count);
            assert_eq!(card["next_review_at"], "2999-01-02T00:00:00.000Z");
            assert_eq!(card["is_due"], false);
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[tokio::test]
async fn blank_schedule_is_not_written_until_grading() -> Result<(), NotionError> {
    let writes = Arc::new(AtomicUsize::new(0));
    let count = writes.clone();
    let stub = Router::new().route(
        PAGE_PATH,
        get(async || Json(unscheduled_page())).patch(move |Json(body): Json<Value>| {
            let index = count.fetch_add(1, Ordering::Relaxed);
            async move {
                let mut saved = unscheduled_page();
                let props = &body["properties"];
                if index == 0 {
                    assert_eq!(props, &json!({"isReviewRequired":{"checkbox":false}}));
                    saved["properties"]["isReviewRequired"]["checkbox"] = json!(false);
                } else {
                    assert_eq!(props["easeFactor"]["number"], 2.5);
                    assert_eq!(props["repetitionCount"]["number"], 1);
                    for (key, ty) in [
                        ("easeFactor", "number"),
                        ("repetitionCount", "number"),
                        ("nextReviewAt", "date"),
                    ] {
                        saved["properties"][key][ty] = props[key][ty].clone();
                    }
                }
                Json(saved)
            }
        }),
    );
    with_api(stub, async |api| {
        let path = format!("/{CARD}");
        let before = Timestamp::now().as_millisecond();
        let read = api.request(Method::GET, &path, Value::Null, 200).await?;
        let due = read["next_review_at"]
            .as_str()
            .expect("due date")
            .parse::<Timestamp>()
            .expect("timestamp");
        assert!((before..=Timestamp::now().as_millisecond()).contains(&due.as_millisecond()));
        assert_eq!(read["is_due"], true);
        assert_eq!(writes.load(Ordering::Relaxed), 0);
        let flag = api
            .request(
                Method::PATCH,
                &path,
                json!({"is_review_required":false}),
                200,
            )
            .await?;
        assert_eq!(flag["is_review_required"], false);
        assert_eq!(flag["is_due"], true);
        let graded = api
            .request(
                Method::POST,
                &format!("{path}/reviews"),
                json!({"rating":4}),
                200,
            )
            .await?;
        assert_eq!(graded["repetition_count"], 1);
        assert_eq!(graded["is_due"], false);
        assert_eq!(writes.load(Ordering::Relaxed), 2);
        Ok(())
    })
    .await
}

#[tokio::test]
async fn a_blank_write_response_does_not_confirm_a_grade() -> Result<(), NotionError> {
    let stub = Router::new().route(
        PAGE_PATH,
        get(async || Json(page())).patch(async || Json(unscheduled_page())),
    );
    with_api(stub, async |api| {
        api.request(
            Method::POST,
            &format!("/{CARD}/reviews"),
            json!({"rating":4}),
            500,
        )
        .await?;
        Ok(())
    })
    .await
}

#[tokio::test]
async fn only_changes_the_requested_flags_including_false() -> Result<(), NotionError> {
    let stub = Router::new().route(
        PAGE_PATH,
        get(async || Json(page())).patch(|Json(body): Json<Value>| async move {
            let mut saved = page();
            if body.get("in_trash").is_some() {
                assert_eq!(body, json!({"in_trash":true}));
                saved["in_trash"] = json!(true);
            } else {
                assert_eq!(
                    body,
                    json!({"properties":{"isReviewRequired":{"checkbox":false}}})
                );
                saved["properties"]["isReviewRequired"]["checkbox"] = json!(false);
            }
            Json(saved)
        }),
    );
    with_api(stub, async |api| {
        let path = format!("/{CARD}");
        let updated = api
            .request(
                Method::PATCH,
                &path,
                json!({"is_review_required":false}),
                200,
            )
            .await?;
        assert_eq!(updated["is_review_required"], false);
        let trashed = api
            .request(Method::PATCH, &path, json!({"in_trash":true}), 200)
            .await?;
        assert_eq!(trashed["in_trash"], true);
        Ok(())
    })
    .await
}

#[tokio::test]
async fn trashed_cards_can_be_restored_but_not_graded() -> Result<(), NotionError> {
    let stub = Router::new().route(
        PAGE_PATH,
        get(async || {
            let mut saved = page();
            saved["in_trash"] = json!(true);
            Json(saved)
        })
        .patch(|Json(body): Json<Value>| async move {
            assert_eq!(body, json!({"in_trash":false}));
            Json(page())
        }),
    );
    with_api(stub, async |api| {
        api.request(
            Method::POST,
            &format!("/{CARD}/reviews"),
            json!({"rating":3}),
            404,
        )
        .await?;
        let result = api
            .request(
                Method::PATCH,
                &format!("/{CARD}"),
                json!({"in_trash":false}),
                200,
            )
            .await?;
        assert_eq!(result["in_trash"], false);
        Ok(())
    })
    .await
}

#[tokio::test]
async fn reads_paginated_blocks_and_nested_children_after_checking_the_parent()
-> Result<(), NotionError> {
    let stub = Router::new().route(PAGE_PATH, get(async || Json(page())))
        .route(&format!("/v1/blocks/{CARD}/children"), get(|Query(query): Query<std::collections::HashMap<String, String>>| async move {
            if let Some(cursor) = query.get("start_cursor") {
                assert_eq!(cursor, "cursor/+?");
                Json(json!({"results":[{"object":"block","id":NESTED,"type":"toggle","has_children":true,"toggle":{"rich_text":[]}}], "has_more":false}))
            } else {
                Json(json!({"results":[{"object":"block", "id":"heading", "type":"heading_1", "has_children":false,
                    "heading_1":{"rich_text":[{"type":"text", "text":{"content":"Back"}, "plain_text":"Back"}]}}], "has_more":true, "next_cursor":"cursor/+?"}))
            }
        }))
        .route(&format!("/v1/blocks/{NESTED}/children"), get(async || Json(json!({
            "results":[{"object":"block", "id":"math", "type":"equation", "has_children":false, "equation":{"expression":"2+2=4"}}], "has_more":false
        }))));
    with_api(stub, async |api| {
        let result = api
            .request(Method::GET, &format!("/{CARD}/blocks"), Value::Null, 200)
            .await?;
        let back = &result["back"]["elements"];
        assert_eq!(back["root"]["children"], json!([NESTED]));
        assert_eq!(back[NESTED]["children"], json!(["math"]));
        assert_eq!(back["math"]["props"]["expression"], "2+2=4");
        assert_eq!(result["front"]["elements"]["root"]["children"], json!([]));
        Ok(())
    })
    .await
}

#[tokio::test]
async fn rejects_answers_beyond_the_renderers_depth_limit_including_generated_lists()
-> Result<(), NotionError> {
    for (levels, status) in [(31, 200), (32, 500)] {
        let mut stub = Router::new().route(PAGE_PATH, get(async || Json(page())));
        let mut parent = CARD.to_owned();
        for level in 1..=levels {
            let id = Uuid::from_u128(100 + level).to_string();
            let item = json!({"object":"block", "id":id, "type":"bulleted_list_item", "has_children":level < levels,
                "bulleted_list_item":{"rich_text":[{"type":"text", "text":{"content":"Answer"}, "plain_text":"Answer"}]}});
            stub = stub.route(
                &format!("/v1/blocks/{parent}/children"),
                get(async move || Json(json!({"results":[item], "has_more":false}))),
            );
            parent = id;
        }
        with_api(stub, async |api| {
            let body = api
                .request(Method::GET, &format!("/{CARD}/blocks"), Value::Null, status)
                .await?;
            if status == 200 {
                assert_eq!(body["front"]["elements"][&parent]["type"], "ListItem");
            } else {
                assert_eq!(
                    body,
                    json!({"error":"Card exceeds the renderer nesting limit"})
                );
            }
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[tokio::test]
async fn keeps_child_pages_and_databases_as_links_without_reading_their_contents()
-> Result<(), NotionError> {
    let stub = Router::new().route(PAGE_PATH, get(async || Json(page())))
        .route(&format!("/v1/blocks/{CARD}/children"), get(async || Json(json!({
            "results":[
                {"object":"block", "id":NESTED, "has_children":true, "type":"child_page", "child_page":{"title":"Answers"}},
                {"object":"block", "id":ID, "has_children":true, "type":"child_database", "child_database":{"title":"Notes"}}
            ], "has_more":false
        }))));
    // No nested routes: following a child link would fail the request.
    with_api(stub, async |api| {
        let blocks = api
            .request(Method::GET, &format!("/{CARD}/blocks"), Value::Null, 200)
            .await?;
        let elements = &blocks["front"]["elements"];
        for (id, title) in [(NESTED, "Answers"), (ID, "Notes")] {
            assert_eq!(
                elements[id],
                json!({"type":"Bookmark", "props":{
                    "url": format!("https://www.notion.so/{}", id.replace('-', "")), "title":title
                }})
            );
        }
        Ok(())
    })
    .await
}

#[tokio::test]
async fn rejects_bad_input_and_client_computed_schedules_before_contacting_notion()
-> Result<(), NotionError> {
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let stub = Router::new().fallback(async move || {
        count.fetch_add(1, Ordering::Relaxed);
        StatusCode::BAD_REQUEST
    });
    with_api(stub, async |api| {
        let card = format!("/{CARD}");
        let review = format!("/{CARD}/reviews");
        for suffix in [
            "?page_size=0",
            "?page_size=101",
            "?page_size=no",
            "?next_cursor=",
            "/invalid/blocks",
            "/%FF",
        ] {
            api.request(Method::GET, suffix, Value::Null, 400).await?;
        }
        for input in [
            json!({}),
            json!({"rating":-1}),
            json!({"rating":6}),
            json!({"rating":2.5}),
            json!({"rating":"4"}),
            json!([4]),
            json!({"rating":1,"ease_factor":3}),
        ] {
            api.request(Method::POST, &review, input, 400).await?;
        }
        for field in ["ease_factor", "repetition_count", "next_review_at"] {
            api.request(
                Method::PATCH,
                &card,
                json!({"in_trash":true,(field):0}),
                400,
            )
            .await?;
            api.request(Method::POST, "", json!({(field):0}), 400)
                .await?;
        }
        api.request(Method::PATCH, &card, json!({}), 400).await?;
        api.request(Method::PATCH, &card, json!({"in_trash":null}), 400)
            .await?;
        api.request(Method::PATCH, &card, json!([true, true]), 400)
            .await?;
        api.request(Method::POST, "", json!(["New"]), 400).await?;
        api.request(Method::POST, "", json!({"title":"a".repeat(2001)}), 400)
            .await?;
        assert_eq!(calls.load(Ordering::Relaxed), 0);
        Ok(())
    })
    .await
}

#[tokio::test]
async fn foreign_and_missing_pages_never_trigger_block_reads_or_writes() -> Result<(), NotionError>
{
    for missing in [false, true] {
        let calls = Arc::new(AtomicUsize::new(0));
        let count = calls.clone();
        let stub = Router::new().fallback(move |method: Method, uri: axum::http::Uri| {
            if method != Method::GET || uri.path() != PAGE_PATH {
                count.fetch_add(1, Ordering::Relaxed);
            }
            async move {
                let mut foreign = page();
                foreign["parent"]["data_source_id"] = json!(NESTED);
                foreign["properties"] = json!({"other":"private-data"});
                (
                    if missing {
                        StatusCode::NOT_FOUND
                    } else {
                        StatusCode::OK
                    },
                    Json(foreign),
                )
            }
        });
        with_api(stub, async |api| {
            for (method, suffix, body) in [
                (Method::GET, "", Value::Null),
                (Method::GET, "/blocks", Value::Null),
                (Method::POST, "/reviews", json!({"rating":5})),
                (Method::PATCH, "", json!({"in_trash":true})),
            ] {
                let error = api
                    .request(method, &format!("/{CARD}{suffix}"), body, 404)
                    .await?;
                assert_eq!(error, json!({"error":"Card not found"}));
            }
            assert_eq!(calls.load(Ordering::Relaxed), 0);
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[tokio::test]
async fn rejects_malformed_schedules_and_mismatched_page_ids_before_grading()
-> Result<(), NotionError> {
    let mut wrong_id = page();
    wrong_id["id"] = json!(NESTED);
    let mut invalid_date = page();
    invalid_date["properties"]["nextReviewAt"]["date"]["start"] = json!("not a date");
    let mut missing_number = page();
    missing_number["properties"]["repetitionCount"] = json!({"type":"number"});
    let mut wrong_type = page();
    wrong_type["properties"]["easeFactor"]["number"] = json!("invalid");
    let mut missing_property = page();
    missing_property["properties"]
        .as_object_mut()
        .expect("properties")
        .remove("nextReviewAt");
    let mut missing_zone = page();
    missing_zone["properties"]["nextReviewAt"]["date"]["start"] = json!("2026-01-01T09:00:00");
    let mut invalid_zone = missing_zone.clone();
    invalid_zone["properties"]["nextReviewAt"]["date"]["time_zone"] = json!("Unknown/Zone");
    for row in [
        wrong_id,
        invalid_date,
        missing_number,
        wrong_type,
        missing_property,
        missing_zone,
        invalid_zone,
    ] {
        let writes = Arc::new(AtomicUsize::new(0));
        let count = writes.clone();
        let stub = Router::new().route(
            PAGE_PATH,
            get(async move || Json(row)).patch(async move || {
                count.fetch_add(1, Ordering::Relaxed);
                Json(page())
            }),
        );
        with_api(stub, async |api| {
            api.request(
                Method::POST,
                &format!("/{CARD}/reviews"),
                json!({"rating":1}),
                500,
            )
            .await?;
            assert_eq!(writes.load(Ordering::Relaxed), 0);
            Ok(())
        })
        .await?;
    }
    Ok(())
}

#[tokio::test]
async fn failed_writes_are_not_replayed_or_reported_as_success() -> Result<(), NotionError> {
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let stub = Router::new().route(
        PAGE_PATH,
        get(async || Json(page())).patch(async move || {
            count.fetch_add(1, Ordering::Relaxed);
            (
                StatusCode::TOO_MANY_REQUESTS,
                [(header::RETRY_AFTER, "0")],
                "private error",
            )
        }),
    );
    with_api(stub, async |api| {
        let error = api
            .request(
                Method::POST,
                &format!("/{CARD}/reviews"),
                json!({"rating":0}),
                500,
            )
            .await?;
        assert_eq!(error, json!({"error":"Internal Server Error"}));
        assert_eq!(calls.load(Ordering::Relaxed), 1);
        Ok(())
    })
    .await
}
