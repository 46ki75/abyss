import { expect, test, vi } from "vitest";
import { blocks, card } from "../../tests/anki";
import { loadBlocks, loadQueue, saveCard } from "./anki";
import { api } from "./client";

test("Anki deadlines allow a rate-limited metadata read, follow-up work, and network overhead", async () => {
  vi.useFakeTimers();
  const requests: Request[] = [];
  const response = Promise.withResolvers<void>();
  const stub = {
    async onRequest({ request }: { request: Request }) {
      requests.push(request);
      await response.promise;
      if (request.url.endsWith("/blocks")) return Response.json(blocks());
      if (request.method === "GET")
        return Response.json({ items: [], next_cursor: null });
      return Response.json(card(1));
    },
  };
  api.use(stub);
  try {
    const { signal } = new AbortController();
    const { page_id } = card(1);
    const pending = [
      loadQueue({ signal }),
      saveCard({ type: "grade", page_id, rating: 3 }, signal),
      saveCard({ type: "flag", page_id, required: true }, signal),
      loadBlocks(page_id, signal),
    ];
    const aborted = () => requests.map(({ signal }) => signal.aborted);
    vi.advanceTimersByTime(18_000);
    expect(aborted()).toEqual([false, false, false, false]);
    vi.advanceTimersByTime(8_000);
    expect(aborted()).toEqual([true, false, false, false]);
    vi.advanceTimersByTime(22_000);
    expect(aborted()).toEqual([true, true, true, false]);
    vi.advanceTimersByTime(10_000);
    expect(aborted()).toEqual([true, true, true, true]);
    response.resolve();
    await Promise.all(pending);
  } finally {
    api.eject(stub);
    vi.useRealTimers();
  }
});
