use jiff::Timestamp;
use nia::BlockTree;
use uuid::Uuid;

use super::{AnkiRepository, Card, CardPage, Change, ListError, Schedule};

pub(super) struct Anki<R> {
    pub(super) repository: R,
}

pub(super) enum Error {
    InvalidInput,
    IncompleteQueue,
    QueueUnavailable {
        kind: &'static str,
        status: Option<u16>,
    },
    NotFound,
    TooDeep,
    Unavailable,
}

impl<R: AnkiRepository> Anki<R> {
    pub(super) async fn list(&self, size: u8, cursor: Option<&str>) -> Result<CardPage, Error> {
        if !(1..=100).contains(&size) || cursor.is_some_and(str::is_empty) {
            return Err(Error::InvalidInput);
        }
        self.repository
            .list(size, cursor)
            .await
            .map_err(|error| match error {
                ListError::Incomplete => Error::IncompleteQueue,
                ListError::Source(error) => {
                    let (kind, status) = R::list_failure(&error);
                    Error::QueueUnavailable { kind, status }
                }
            })
    }

    async fn lookup(&self, id: Uuid) -> Result<Card, Error> {
        self.repository
            .get(id)
            .await
            .map_err(|_| Error::Unavailable)?
            .ok_or(Error::NotFound)
    }

    pub(super) async fn get(&self, id: Uuid) -> Result<Card, Error> {
        let card = self.lookup(id).await?;
        if card.in_trash {
            return Err(Error::NotFound);
        }
        Ok(card)
    }

    pub(super) async fn blocks(&self, id: Uuid) -> Result<BlockTree, Error> {
        let card = self.get(id).await?;
        self.repository
            .blocks(&card)
            .await
            .map_err(|_| Error::Unavailable)
    }

    pub(super) async fn create(&self, title: Option<&str>) -> Result<Card, Error> {
        let title = title.unwrap_or("No Title");
        if title.chars().count() > 2_000 {
            return Err(Error::InvalidInput);
        }
        self.repository
            .create(title, Schedule::new(Timestamp::now()))
            .await
            .map_err(|_| Error::Unavailable)
    }

    pub(super) async fn set_flags(
        &self,
        id: Uuid,
        is_review_required: Option<bool>,
        in_trash: Option<bool>,
    ) -> Result<Card, Error> {
        if is_review_required.is_none() && in_trash.is_none() {
            return Err(Error::InvalidInput);
        }
        let card = self.lookup(id).await?;
        if card.in_trash && in_trash != Some(false) {
            return Err(Error::NotFound);
        }
        let change = Change::Flags {
            is_review_required,
            in_trash,
        };
        self.repository
            .update(&card, change)
            .await
            .map_err(|_| Error::Unavailable)
    }

    pub(super) async fn review(&self, id: Uuid, rating: u8) -> Result<Card, Error> {
        if rating > 5 {
            return Err(Error::InvalidInput);
        }
        let card = self.get(id).await?;
        let schedule = card
            .schedule
            .review(rating, Timestamp::now())
            .ok_or(Error::Unavailable)?;
        self.repository
            .update(&card, Change::Review(schedule))
            .await
            .map_err(|_| Error::Unavailable)
    }
}
