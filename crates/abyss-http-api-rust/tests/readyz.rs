//! Exercise the production HTTP stack with a test-owned health repository.

mod common;

use std::{
    io,
    sync::{Arc, Mutex},
};

use abyss_http_api_rust::{app, health::HealthRepository, logging};
use axum::http::{StatusCode, header::CONTENT_TYPE};
use common::{StubBookmarkRepository, StubEnglishPhraseRepository, TestResult, request};
use serde_json::{Value, json};

// Our subscriber is thread-local but tracing caches callsite interest
// process-wide. Don't register request events on another test thread while
// the log capture is being installed under `cargo test`.
static REQUESTS: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

enum StubHealthRepository {
    Available,
    Unavailable,
}

impl HealthRepository for StubHealthRepository {
    type Error = io::Error;

    async fn check(&self) -> Result<(), Self::Error> {
        match self {
            Self::Available => Ok(()),
            Self::Unavailable => Err(io::Error::other("internal dependency failure")),
        }
    }
}

async fn get_json(
    repository: impl HealthRepository,
    path: &str,
) -> TestResult<(StatusCode, Value)> {
    let _requests = REQUESTS.lock().await;
    let response = request(
        app(
            repository,
            StubBookmarkRepository(None),
            StubEnglishPhraseRepository(None),
            common::offline_anki(),
        ),
        "GET",
        path,
    )
    .await?;
    assert_eq!(
        response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("application/json"),
        "GET {path} returned {}",
        response.status()
    );
    Ok((response.status(), serde_json::from_slice(response.body())?))
}

#[tokio::test]
async fn ready_when_dependencies_are_available() -> TestResult {
    let (status, body) = get_json(StubHealthRepository::Available, "/api/rust/readyz").await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "service": "rust", "status": "ready" }));
    Ok(())
}

#[tokio::test]
async fn unavailable_without_exposing_repository_errors() -> TestResult {
    let (status, body) = get_json(StubHealthRepository::Unavailable, "/api/rust/readyz").await?;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(body, json!({ "service": "rust", "status": "not_ready" }));
    Ok(())
}

#[tokio::test]
async fn health_is_independent_of_readiness() -> TestResult {
    let (status, body) = get_json(StubHealthRepository::Unavailable, "/api/rust/health").await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body, json!({ "service": "rust", "status": "ok" }));
    Ok(())
}

#[derive(Default)]
struct LogBuffer(Mutex<Vec<u8>>);

impl io::Write for &LogBuffer {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.0.lock().expect("log buffer poisoned").write(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn logs_each_response_without_request_or_dependency_secrets() -> TestResult {
    let _requests = REQUESTS.lock().await;
    let health = "/api/rust/health";
    let ready = "/api/rust/readyz";
    for (method, path, route, status, level) in [
        ("GET", health, Some(health), 200, "INFO"),
        ("GET", ready, Some(ready), 503, "ERROR"),
        (
            "GET",
            "/api/rust/anki",
            Some("/api/rust/anki"),
            500,
            "ERROR",
        ),
        ("GET", "/api/rust/private-path", None, 404, "WARN"),
        ("PROPFIND", "/api/rust/private-path", None, 404, "WARN"),
        (
            "POST",
            "/api/rust/anki/private-card/reviews",
            Some("/api/rust/anki/{page_id}/reviews"),
            400,
            "WARN",
        ),
    ] {
        let stdout = Arc::new(LogBuffer::default());
        let stderr = Arc::new(LogBuffer::default());
        let _guard = tracing::subscriber::set_default(logging::subscriber(
            stdout.clone(),
            stderr.clone(),
            false,
        ));
        let response = request(
            app(
                StubHealthRepository::Unavailable,
                StubBookmarkRepository(None),
                StubEnglishPhraseRepository(None),
                common::offline_anki(),
            ),
            method,
            &format!("{path}?next_cursor=private-query"),
        )
        .await?;
        assert_eq!(response.status(), status);
        let (output, other) = if status >= 500 {
            (stderr, stdout)
        } else {
            (stdout, stderr)
        };
        assert!(other.0.lock().expect("log buffer poisoned").is_empty());
        let bytes = output.0.lock().expect("log buffer poisoned");
        let line = std::str::from_utf8(&bytes)?;
        assert_eq!(line.lines().count(), 1);
        assert!(!line.contains("private-") && !line.contains("internal dependency failure"));
        let log: Value = serde_json::from_str(line)?;
        if path == "/api/rust/anki" {
            assert_eq!(log["error.type"], "anki.configuration");
        } else {
            assert!(log.get("error.type").is_none());
        }
        assert_eq!(log["level"], level);
        assert_eq!(log["service.name"], "abyss-http-api-rust");
        assert_eq!(log["message"], "Request completed");
        assert_eq!(
            log["http.request.method"],
            if method == "PROPFIND" {
                "_OTHER"
            } else {
                method
            }
        );
        assert_eq!(log["http.response.status_code"], status);
        assert_eq!(log.get("http.route"), route.map(Value::from).as_ref());
        assert!(log["duration_ms"].as_f64().is_some_and(|ms| ms >= 0.0));
        assert!(log["timestamp"].as_str().is_some_and(|s| s.ends_with('Z')));
    }
    Ok(())
}
