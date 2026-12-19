//! Abyss Rust HTTP API.

use std::io::{self, IsTerminal};

use abyss_http_api_rust::{
    anki::NotionAnkiRepository, app, bookmark::NotionBookmarkRepository,
    english_phrase::NotionEnglishPhraseRepository, health::DefaultHealthRepository, logging,
};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing::subscriber::set_global_default(logging::subscriber(
        io::stdout,
        io::stderr,
        io::stdout().is_terminal(),
    ))?;
    let port = std::env::var("PORT").unwrap_or_else(|_| "3001".into());
    let listener = TcpListener::bind(("127.0.0.1", port.parse::<u16>()?)).await?;
    let bookmarks = NotionBookmarkRepository::from_env()?;
    let phrases = NotionEnglishPhraseRepository::from_env()?;
    let anki = NotionAnkiRepository::from_env()?;
    axum::serve(
        listener,
        app(DefaultHealthRepository, bookmarks, phrases, anki),
    )
    .await?;
    Ok(())
}
