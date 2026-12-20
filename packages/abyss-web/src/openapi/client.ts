import createClient from "openapi-fetch";
import type { paths } from "./schema";

export const api = createClient<paths>({ redirect: "error" });

// Combine the caller's cancellation with a deadline without requiring AbortSignal.any.
export async function loadCollection<T>(
  signal: AbortSignal,
  request: (options: { signal: AbortSignal; cache: "no-store" }) => Promise<T>,
  timeoutMs = 15_000,
) {
  signal.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await request({ signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
