//! Abyss Rust HTTP API.

use abyss_http_api_rust::{app, health::DefaultHealthRepository};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port = std::env::var("PORT").unwrap_or_else(|_| "3001".into());
    let listener = TcpListener::bind(("127.0.0.1", port.parse::<u16>()?)).await?;
    axum::serve(listener, app(DefaultHealthRepository)).await?;
    Ok(())
}
