import { expect, test, vi } from "vitest";
import { blocks, card } from "../../tests/anki";
import { loadBlocks, saveCard } from "./anki";
import { api } from "./client";

test("Anki deadlines allow the server's metadata check plus the block traversal or write", async () => {
  vi.useFakeTimers();
  const requests: Request[] = [];
  const response = Promise.withResolvers<void>();
  const stub = {
    async onRequest({ request }: { request: Request }) {
      requests.push(request);
      await response.promise;
      return Response.json(request.method === "GET" ? blocks() : card(1));
    },
  };
  api.use(stub);
  try {
    const { signal } = new AbortController();
    const { page_id } = card(1);
    const sections = loadBlocks(page_id, signal);
    const review = saveCard({ type: "grade", page_id, rating: 3 }, signal);
    vi.advanceTimersByTime(16_000);
    expect(requests[1].signal.aborted).toBe(false);
    vi.advanceTimersByTime(22_000);
    expect(requests[0].signal.aborted).toBe(false);
    expect(requests[1].signal.aborted).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(requests[0].signal.aborted).toBe(true);
    response.resolve();
    await Promise.all([sections, review]);
  } finally {
    api.eject(stub);
    vi.useRealTimers();
  }
});
