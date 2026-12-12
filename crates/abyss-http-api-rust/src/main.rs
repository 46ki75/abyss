//! Abyss Rust HTTP API.

use axum::{Json, Router, routing::get};
use serde_json::json;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port = std::env::var("PORT").unwrap_or_else(|_| "3001".into());
    let listener = TcpListener::bind(("127.0.0.1", port.parse::<u16>()?)).await?;
    let app = Router::new().route(
        "/api/rust/health",
        get(async || Json(json!({ "service": "rust", "status": "ok" }))),
    );
    axum::serve(listener, app).await?;
    Ok(())
}
