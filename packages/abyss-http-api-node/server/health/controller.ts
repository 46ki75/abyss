import { defineHandler } from "nitro";
import type { ReadinessUseCase } from "./use-case";

interface ReadinessResponse {
  service: "node";
  status: "ready" | "not_ready";
}

export function createReadinessHandler(useCase: ReadinessUseCase) {
  return defineHandler(async (event): Promise<ReadinessResponse> => {
    const { ready } = await useCase.execute();
    event.res.status = ready ? 200 : 503;
    return { service: "node", status: ready ? "ready" : "not_ready" };
  });
}
