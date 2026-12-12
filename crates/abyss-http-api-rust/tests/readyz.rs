//! Exercise the production HTTP stack with a test-owned health repository.

use std::{io, time::Duration};

use abyss_http_api_rust::{app, health::HealthRepository};
use axum::{
    body::{Body, to_bytes},
    http::{StatusCode, header::CONTENT_TYPE},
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

async fn get_json(
    repository: impl HealthRepository,
    path: &str,
) -> TestResult<(StatusCode, Value)> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let uri = format!("http://{}{path}", listener.local_addr()?).parse()?;
    let client = Client::builder(TokioExecutor::new()).build_http::<Body>();
    let request = async {
        let response = client.get(uri).await?;
        let (parts, body) = response.into_parts();
        assert_eq!(
            parts
                .headers
                .get(CONTENT_TYPE)
                .and_then(|v| v.to_str().ok()),
            Some("application/json"),
            "GET {path} returned {}",
            parts.status
        );
        let bytes = to_bytes(Body::new(body), 1024).await?;
        Ok((parts.status, serde_json::from_slice(&bytes)?))
    };

    // Dropping the server future closes the listener as soon as the request finishes.
    tokio::select! {
        result = axum::serve(listener, app(repository)) => panic!("server stopped early: {result:?}"),
        result = timeout(Duration::from_secs(5), request) => result?,
    }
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
