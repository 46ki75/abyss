//! Request logging for the Rust HTTP API.

use std::time::Instant;

use axum::{
    extract::{MatchedPath, Request},
    http::Method,
    middleware::Next,
    response::Response,
};
use tracing::{Level, Subscriber};
use tracing_subscriber::{
    filter::Targets,
    fmt::{MakeWriter, writer::MakeWriterExt},
    prelude::*,
};

/// Format application events as JSON Lines off-terminal and send errors to stderr.
pub fn subscriber(
    stdout: impl for<'a> MakeWriter<'a> + Send + Sync + 'static,
    stderr: impl for<'a> MakeWriter<'a> + Send + Sync + 'static,
    terminal: bool,
) -> impl Subscriber + Send + Sync {
    let layer = tracing_subscriber::fmt::layer()
        .with_target(false)
        .with_writer(stderr.with_max_level(Level::ERROR).or_else(stdout));
    let format = if terminal {
        layer.compact().boxed()
    } else {
        layer.json().flatten_event(true).boxed()
    };
    tracing_subscriber::registry()
        .with(Targets::new().with_target(env!("CARGO_CRATE_NAME"), Level::INFO))
        .with(format)
}

/// Safe diagnostics attached to the response, not sent to the client.
#[derive(Clone, Copy)]
pub(crate) struct Failure {
    pub kind: &'static str,
    pub upstream_status: Option<u16>,
}

pub(crate) async fn log_request(
    method: Method,
    route: Option<MatchedPath>,
    request: Request,
    next: Next,
) -> Response {
    let started = Instant::now();
    let response = next.run(request).await;
    let duration_ms = started.elapsed().as_micros() as f64 / 1000.0;
    let status = response.status();
    let failure = response.extensions().get::<Failure>();
    let method = match method.as_str() {
        "GET" | "HEAD" | "POST" | "PUT" | "DELETE" | "CONNECT" | "OPTIONS" | "TRACE" | "PATCH" => {
            method.as_str()
        }
        _ => "_OTHER",
    };

    // tracing requires a static level at each call site.
    macro_rules! completed {
        ($level:expr) => {
            tracing::event!(
                $level,
                service.name = env!("CARGO_PKG_NAME"),
                http.request.method = method,
                http.route = route.as_ref().map(MatchedPath::as_str),
                http.response.status_code = status.as_u16(),
                "error.type" = failure.map(|f| f.kind),
                upstream.status_code = failure.and_then(|f| f.upstream_status),
                duration_ms,
                "Request completed"
            )
        };
    }
    if status.is_server_error() {
        completed!(Level::ERROR);
    } else if status.is_client_error() {
        completed!(Level::WARN);
    } else {
        completed!(Level::INFO);
    }
    response
}
