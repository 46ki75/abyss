import { expect, test, vi } from "vitest";
import { loadCollection } from "./client";

test("the collection deadline only aborts outstanding requests", async () => {
  vi.useFakeTimers();
  try {
    const parent = new AbortController();
    const completed = await loadCollection(
      parent.signal,
      async ({ signal }) => signal,
    );
    const response = Promise.withResolvers<void>();
    const pending = loadCollection(parent.signal, async ({ signal }) => {
      await response.promise;
      return signal;
    });
    vi.advanceTimersByTime(15000);
    response.resolve();
    expect((await pending).aborted).toBe(true);
    expect(completed.aborted).toBe(false);
    expect(parent.signal.aborted).toBe(false);
    parent.abort();
    expect(completed.aborted).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
