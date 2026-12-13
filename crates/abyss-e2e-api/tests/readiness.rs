//! Verify readiness through the same public routes an external client calls.

mod common;

use common::{TestResult, get_json};
use serde_json::{Value, json};

async fn check_readiness(service: &str) -> TestResult {
    let response = get_json(&format!("/api/{service}/readyz")).await?;
    // A routing regression could return private data instead of readiness.
    let body = response.json::<Value>().await?;
    assert!(
        body == json!({ "service": service, "status": "ready" }),
        "unexpected {service} readiness response"
    );
    Ok(())
}

#[tokio::test]
#[ignore = "requires a running Abyss deployment"]
async fn node_is_ready() -> TestResult {
    check_readiness("node").await
}

#[tokio::test]
#[ignore = "requires a running Abyss deployment"]
async fn rust_is_ready() -> TestResult {
    check_readiness("rust").await
}
