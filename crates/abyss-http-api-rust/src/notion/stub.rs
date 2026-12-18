use axum::Router;
use tokio::{net::TcpListener, time::timeout};

use super::*;

pub(crate) const ID: &str = "00000000-0000-0000-0000-000000000001";
pub(crate) const QUERY: &str = "/v1/data_sources/00000000-0000-0000-0000-000000000001/query";

pub(crate) async fn with_source<T>(
    stub: Router,
    source: Option<&str>,
    run: impl AsyncFnOnce(DataSource) -> Result<T, NotionError>,
) -> Result<T, NotionError> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind Notion stub");
    let api = format!(
        "http://{}/v1",
        listener.local_addr().expect("bound address")
    );
    let source = DataSource::new(api, Some("test-token".into()), source.map(str::to_owned))?;
    tokio::select! {
        result = axum::serve(listener, stub) => panic!("Notion stub stopped early: {result:?}"),
        result = timeout(Duration::from_secs(5), run(source)) => result.expect("Notion lookup timed out"),
    }
}
