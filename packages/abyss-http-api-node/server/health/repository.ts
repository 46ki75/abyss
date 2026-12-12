export interface HealthRepository {
  /** Reject if a dependency required to accept traffic is unavailable. */
  check(): Promise<void>;
}

export class DefaultHealthRepository implements HealthRepository {
  async check(): Promise<void> {
    // The service currently has no external dependencies to check.
  }
}
