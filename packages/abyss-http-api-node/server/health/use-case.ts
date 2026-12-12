import type { HealthRepository } from "./repository";

export interface ReadinessUseCaseOutput {
  ready: boolean;
}

export class ReadinessUseCase {
  constructor(private readonly repository: HealthRepository) {}

  async execute(): Promise<ReadinessUseCaseOutput> {
    try {
      await this.repository.check();
      return { ready: true };
    } catch {
      return { ready: false };
    }
  }
}
