import { z } from "zod";

function statusResponse<T extends string>(status: T) {
  return z.strictObject({
    service: z.literal("node"),
    status: z.literal(status),
  });
}

export const healthResponse = statusResponse("ok").meta({
  id: "NodeHealthResponse",
});
export const readyResponse = statusResponse("ready").meta({
  id: "NodeReadyResponse",
});
export const notReadyResponse = statusResponse("not_ready").meta({
  id: "NodeNotReadyResponse",
});

export type HealthResponse = z.infer<typeof healthResponse>;
export type ReadinessResponse =
  z.infer<typeof readyResponse> | z.infer<typeof notReadyResponse>;
