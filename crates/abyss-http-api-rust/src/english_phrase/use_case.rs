use super::{EnglishPhrase, EnglishPhraseRepository};

pub(super) struct ListEnglishPhrasesUseCase<R> {
    pub(super) repository: R,
}

impl<R: EnglishPhraseRepository> ListEnglishPhrasesUseCase<R> {
    pub(super) async fn execute(&self) -> Option<Vec<EnglishPhrase>> {
        self.repository.list().await.ok()
    }
}
