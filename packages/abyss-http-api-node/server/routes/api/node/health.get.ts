import { defineHandler } from "nitro";
import type { HealthResponse } from "../../../health/contract";

export default defineHandler((): HealthResponse => ({
  service: "node",
  status: "ok",
}));
