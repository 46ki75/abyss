use std::convert::Infallible;

use super::HealthRepository;

/// Readiness does not depend on optional integrations such as Notion.
pub struct DefaultHealthRepository;

impl HealthRepository for DefaultHealthRepository {
    type Error = Infallible;

    async fn check(&self) -> Result<(), Self::Error> {
        Ok(())
    }
}
