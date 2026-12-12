use std::convert::Infallible;

use super::HealthRepository;

/// The service currently has no external dependencies to check.
pub struct DefaultHealthRepository;

impl HealthRepository for DefaultHealthRepository {
    type Error = Infallible;

    async fn check(&self) -> Result<(), Self::Error> {
        Ok(())
    }
}
