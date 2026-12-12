import { createReadinessHandler } from "../../../health/controller";
import {
  DefaultHealthRepository,
  type HealthRepository,
} from "../../../health/repository";
import { ReadinessUseCase } from "../../../health/use-case";

export function readinessRoute(repository: HealthRepository) {
  return createReadinessHandler(new ReadinessUseCase(repository));
}

export default readinessRoute(new DefaultHealthRepository());
