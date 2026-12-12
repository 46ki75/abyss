//! Verify readiness through the same public routes an external client calls.

use std::{env, time::Duration};

use reqwest::{
    Client, StatusCode, Url,
    header::{CONTENT_TYPE, HeaderValue},
    redirect::Policy,
};
use serde_json::{Value, json};

type TestResult = Result<(), Box<dyn std::error::Error>>;

fn is_abyss_deployment(base: &str) -> bool {
    base.trim_end_matches('/')
        .strip_prefix("https://abyss-")
        .and_then(|host| host.strip_suffix("-46ki75s-projects.vercel.app"))
        .is_some_and(|id| {
            id.len() == 9
                && id
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

async fn check_readiness(service: &str) -> TestResult {
    let base = env::var("BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:3000".to_owned());
    let url = Url::parse(&base)?.join(&format!("/api/{service}/readyz"))?;
    let client = Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(Policy::none())
        .build()?;
    let mut request = client.get(url);
    if let Ok(secret) = env::var("VERCEL_AUTOMATION_BYPASS_SECRET") {
        if !is_abyss_deployment(&base) {
            return Err("Refusing to send the bypass secret outside an Abyss deployment".into());
        }
        let mut value = HeaderValue::from_str(&secret)?;
        value.set_sensitive(true);
        request = request.header("x-vercel-protection-bypass", value);
    }
    let response = request.send().await?;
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
