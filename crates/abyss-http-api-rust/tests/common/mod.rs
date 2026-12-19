use std::{io, time::Duration};

use abyss_http_api_rust::{
    anki::NotionAnkiRepository,
    bookmark::{Bookmark, BookmarkRepository},
    english_phrase::{EnglishPhrase, EnglishPhraseRepository},
};
use axum::{
    Router,
    body::{Body, Bytes, to_bytes},
    http::{Request, Response},
};
use hyper_util::{client::legacy::Client, rt::TokioExecutor};
use tokio::{net::TcpListener, time::timeout};

pub type TestResult<T = ()> = Result<T, Box<dyn std::error::Error>>;

pub fn offline_anki() -> NotionAnkiRepository {
    NotionAnkiRepository::new(None, None).expect("create unconfigured repository")
}

pub struct StubBookmarkRepository(pub Option<Vec<Bookmark>>);

impl BookmarkRepository for StubBookmarkRepository {
    type Error = io::Error;

    async fn list(&self) -> Result<Vec<Bookmark>, Self::Error> {
        self.0
            .clone()
            .ok_or_else(|| io::Error::other("internal dependency failure"))
    }
}

pub struct StubEnglishPhraseRepository(pub Option<Vec<EnglishPhrase>>);

impl EnglishPhraseRepository for StubEnglishPhraseRepository {
    type Error = io::Error;

    async fn list(&self) -> Result<Vec<EnglishPhrase>, Self::Error> {
        self.0
            .clone()
            .ok_or_else(|| io::Error::other("internal dependency failure"))
    }
}

pub async fn request(router: Router, method: &str, path: &str) -> TestResult<Response<Bytes>> {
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
        let bytes = to_bytes(Body::new(body), 4096).await?;
        Ok(Response::from_parts(parts, bytes))
    };

    // Dropping the server future closes the listener as soon as the request finishes.
    tokio::select! {
        result = axum::serve(listener, router) => panic!("server stopped early: {result:?}"),
        result = timeout(Duration::from_secs(5), send) => result?,
    }
}
