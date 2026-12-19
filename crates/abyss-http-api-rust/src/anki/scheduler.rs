use chrono::{DateTime, Utc};

/// Server-owned state stored on the Notion card.
#[derive(Debug, PartialEq)]
pub struct Schedule {
    /// Multiplier used by the original six-grade scheduler.
    pub ease_factor: f64,
    /// Consecutive successful reviews.
    pub repetition_count: u32,
    /// Due instant, in UTC.
    pub next_review_at: DateTime<Utc>,
}

impl Schedule {
    pub(super) fn new(now: DateTime<Utc>) -> Self {
        Self {
            ease_factor: 2.5,
            repetition_count: 0,
            next_review_at: now,
        }
    }

    pub(super) fn timestamp(&self) -> String {
        self.next_review_at
            .to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
    }

    pub(super) fn review(&self, rating: u8, now: DateTime<Utc>) -> Option<Self> {
        // Internal's modified SM-2 resets repetitions *before* computing the
        // interval for grade 2. The 1.3 floor applies only to failed grades.
        let (ease_factor, repetition_count, days) = match rating {
            0..=2 => ((self.ease_factor * 0.85).max(1.3), 0, 0.5),
            3..=5 => {
                let misses = f64::from(5 - rating);
                let ease = self.ease_factor + 0.1 - misses * (0.08 + misses * 0.02);
                let count = self.repetition_count.checked_add(1)?;
                let multiplier = [1.0, 1.5, 2.0][usize::from(rating - 3)];
                let days = (ease.powf(f64::from(count)) * multiplier).min(91.25);
                (ease, count, days)
            }
            _ => return None,
        };
        // Match JavaScript Date's truncation of the final timestamp, not the interval.
        let millis = now.timestamp_millis() as f64 + days * 24.0 * 60.0 * 60.0 * 1000.0;
        Some(Self {
            ease_factor,
            repetition_count,
            next_review_at: DateTime::from_timestamp_millis(millis as i64)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_original_client_for_every_grade() -> Result<(), chrono::ParseError> {
        let now = "2026-09-22T12:34:56.789Z".parse()?;
        let card = Schedule {
            repetition_count: 2,
            ..Schedule::new(now)
        };
        for (rating, ease, count, due) in [
            (0, 2.125, 0, "2026-09-23T00:34:56.789Z"),
            (1, 2.125, 0, "2026-09-23T00:34:56.789Z"),
            (2, 2.125, 0, "2026-09-23T00:34:56.789Z"),
            (3, 2.3600000000000003, 3, "2026-10-05T16:02:40.507Z"),
            (4, 2.5, 3, "2026-10-15T23:04:56.789Z"),
            (5, 2.6, 3, "2026-10-27T16:13:49.589Z"),
        ] {
            assert_eq!(
                card.review(rating, now),
                Some(Schedule {
                    ease_factor: ease,
                    repetition_count: count,
                    next_review_at: due.parse()?,
                })
            );
        }
        Ok(())
    }

    #[test]
    fn preserves_the_failure_floor_and_success_cap_without_overflow()
    -> Result<(), chrono::ParseError> {
        let now = "2026-09-22T12:34:56.789Z".parse()?;
        let mut card = Schedule {
            ease_factor: 1.3,
            repetition_count: 4,
            next_review_at: now,
        };
        assert_eq!(card.review(2, now).expect("valid grade").ease_factor, 1.3);
        assert_eq!(
            card.review(3, now).expect("valid grade").next_review_at,
            "2026-09-24T14:59:26.308Z".parse::<DateTime<Utc>>()?
        );
        card.repetition_count = u32::MAX - 1;
        let capped = card.review(5, now).expect("valid grade");
        assert_eq!(
            capped.next_review_at,
            "2026-12-22T18:34:56.789Z".parse::<DateTime<Utc>>()?
        );
        assert!(capped.review(5, now).is_none());
        assert!(card.review(6, now).is_none());
        Ok(())
    }
}
