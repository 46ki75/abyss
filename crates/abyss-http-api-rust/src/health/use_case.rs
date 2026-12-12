use super::repository::HealthRepository;

pub(super) struct ReadinessUseCase<R> {
    pub(super) repository: R,
}

pub(super) enum ReadinessUseCaseOutput {
    Ready,
    NotReady,
}

impl<R: HealthRepository> ReadinessUseCase<R> {
    pub(super) async fn execute(&self) -> ReadinessUseCaseOutput {
        match self.repository.check().await {
            Ok(()) => ReadinessUseCaseOutput::Ready,
            Err(_) => ReadinessUseCaseOutput::NotReady,
        }
    }
}
