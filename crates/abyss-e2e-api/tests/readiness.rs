//! Verify readiness through the same public routes an external client calls.

use std::{env, time::Duration};

use reqwest::{Client, StatusCode, Url, header::CONTENT_TYPE, redirect::Policy};
use serde_json::{Value, json};

type TestResult = Result<(), Box<dyn std::error::Error>>;

async fn check_readiness(service: &str) -> TestResult {
    let base = env::var("BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:3000".to_owned());
    let url = Url::parse(&base)?.join(&format!("/api/{service}/readyz"))?;
    let client = Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(Policy::none())
        .build()?;
    let response = client.get(url).send().await?;
    assert_eq!(response.status(), StatusCode::OK);
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .ok_or("missing Content-Type")?
        .to_str()?;
    assert_eq!(content_type.split(';').next(), Some("application/json"));
    assert_eq!(
        response.json::<Value>().await?,
        json!({ "service": service, "status": "ready" })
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
