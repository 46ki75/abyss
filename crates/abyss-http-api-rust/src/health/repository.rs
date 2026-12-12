//! Health repository contract.

mod default;

pub use default::DefaultHealthRepository;

/// Checks the dependencies required for this service to accept traffic.
pub trait HealthRepository: Send + Sync + 'static {
    /// Failure reported by the underlying dependency check.
    type Error: std::error::Error + Send + Sync;

    /// Succeeds only when all required dependencies are available.
    fn check(&self) -> impl Future<Output = Result<(), Self::Error>> + Send;
}
