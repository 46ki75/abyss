//! Exercise the production HTTP stack with a test-owned health repository.

use std::{
    io,
    sync::{Arc, Mutex},
    time::Duration,
};

use abyss_http_api_rust::{app, health::HealthRepository, logging};
use axum::{
    body::{Body, Bytes, to_bytes},
    http::{Request, Response, StatusCode, header::CONTENT_TYPE},
};
use hyper_util::{client::legacy::Client, rt::TokioExecutor};
use serde_json::{Value, json};
use tokio::{net::TcpListener, time::timeout};

type TestResult<T = ()> = Result<T, Box<dyn std::error::Error>>;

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

async fn request(
    repository: impl HealthRepository,
    method: &str,
    path: &str,
) -> TestResult<Response<Bytes>> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let req = Request::builder()
        .method(method)
        .uri(format!("http://{}{path}", listener.local_addr()?))
        .header("authorization", "Bearer private-auth")
        .header("cookie", "session=private-cookie")
        .header("x-vercel-trusted-oidc-idp-token", "private-token")
        .body(if method == "GET" {
            Body::empty()
        } else {
            Body::from("private-body")
        })?;
    let client = Client::builder(TokioExecutor::new()).build_http::<Body>();
    let send = async {
        let (parts, body) = client.request(req).await?.into_parts();
        let bytes = to_bytes(Body::new(body), 1024).await?;
        Ok(Response::from_parts(parts, bytes))
    };

    // Dropping the server future closes the listener as soon as the request finishes.
    tokio::select! {
        result = axum::serve(listener, app(repository)) => panic!("server stopped early: {result:?}"),
        result = timeout(Duration::from_secs(5), send) => result?,
    }
}

async fn get_json(
    repository: impl HealthRepository,
    path: &str,
) -> TestResult<(StatusCode, Value)> {
    let response = request(repository, "GET", path).await?;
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
    for (method, path, status, level) in [
        ("GET", "/api/rust/health", 200, "INFO"),
        ("GET", "/api/rust/readyz", 503, "ERROR"),
        ("GET", "/api/rust/private-path", 404, "WARN"),
        ("PROPFIND", "/api/rust/private-path", 404, "WARN"),
    ] {
        let stdout = Arc::new(LogBuffer::default());
        let stderr = Arc::new(LogBuffer::default());
        let _guard = tracing::subscriber::set_default(logging::subscriber(
            stdout.clone(),
            stderr.clone(),
            false,
        ));
        let response = request(
            StubHealthRepository::Unavailable,
            method,
            &format!("{path}?key=private-query"),
        )
        .await?;
        assert_eq!(response.status(), status);
        let (output, other) = if status == 503 {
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
        assert_eq!(
            log.get("http.route"),
            (status != 404).then(|| json!(path)).as_ref()
        );
        assert!(log["duration_ms"].as_f64().is_some_and(|ms| ms >= 0.0));
        assert!(log["timestamp"].as_str().is_some_and(|s| s.ends_with('Z')));
    }
    Ok(())
}
