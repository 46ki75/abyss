use std::{env, time::Duration};

use reqwest::{
    Client, Response, StatusCode, Url,
    header::{CONTENT_TYPE, HeaderValue},
    redirect::Policy,
};

pub type TestResult<T = ()> = Result<T, Box<dyn std::error::Error>>;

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

pub async fn get_json(path: &str) -> TestResult<Response> {
    get_json_with(path, &[], Duration::from_secs(15)).await
}

pub async fn get_json_with(
    path: &str,
    query: &[(&str, &str)],
    timeout: Duration,
) -> TestResult<Response> {
    let base = env::var("BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:3000".to_owned());
    let mut url = Url::parse(&base)?;
    url.set_path(path);
    if !query.is_empty() {
        url.query_pairs_mut().extend_pairs(query);
    }
    let client = Client::builder()
        .timeout(timeout)
        .redirect(Policy::none())
        .build()?;
    let preview = is_abyss_deployment(&base);
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    let mut request = client.get(url);
    if let Ok(token) = env::var("ABYSS_PREVIEW_OIDC_TOKEN") {
        if !preview {
            return Err("Refusing to send the OIDC token outside an Abyss deployment".into());
        }
        let mut value = HeaderValue::from_str(&token)?;
        value.set_sensitive(true);
        request = request.header("x-vercel-trusted-oidc-idp-token", value);
    }
    if path.starts_with("/api/rust/anki") && !preview && !loopback {
        return Err("Anki reads require an Abyss deployment or loopback".into());
    }
    // Request URLs can contain private page IDs and opaque Notion cursors.
    let response = request.send().await.map_err(reqwest::Error::without_url)?;
    if response.status() != StatusCode::OK {
        return Err(format!("expected HTTP 200, got {}", response.status()).into());
    }
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .ok_or("missing Content-Type")?
        .to_str()?;
    assert!(
        content_type.split(';').next() == Some("application/json"),
        "expected JSON"
    );
    Ok(response)
}
