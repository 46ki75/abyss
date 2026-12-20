import { api, loadCollection } from "./client";
import type { components } from "./schema";

export type Card = components["schemas"]["AnkiResponse"];
export type Blocks = components["schemas"]["AnkiBlocks"];
export type Change =
  | { type: "create" }
  | { type: "flag"; page_id: string; required: boolean }
  | { type: "grade"; page_id: string; rating: number };

export class IncompleteQueue extends Error {}
export class CardNotFound extends Error {}
export class CardTooDeep extends Error {}

// Rust may retry one rate-limited read (8 s + 1 s + 8 s). Leave 5 s for
// transport, then add the block traversal or single write where applicable.
const readDeadline = 22_000;

function checkedCard(card?: Card) {
  if (
    !card?.page_id ||
    typeof card.is_due !== "boolean" ||
    typeof card.is_review_required !== "boolean" ||
    card.in_trash
  ) {
    throw new Error("Invalid Anki card");
  }
  return card;
}

/** The first candidate can move on a later page. Only the return value is a complete pass. */
export async function loadQueue({
  signal,
  onFirst,
}: {
  signal: AbortSignal;
  onFirst?: (card: Card) => void;
}) {
  const cards = new Map<string, Card>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const { data, error, response } = await loadCollection(
      signal,
      (options) =>
        api.GET("/api/rust/anki", {
          ...options,
          params: { query: { next_cursor: cursor } },
        }),
      readDeadline,
    );
    if (response.status === 502 && error?.error === "Incomplete Anki query")
      throw new IncompleteQueue();
    if (!Array.isArray(data?.items)) throw new Error("Invalid Anki queue");
    // A rescheduled card can reappear on a later page. Keep its latest
    // position as well as its latest metadata, without grading it twice.
    for (const card of data.items) {
      cards.delete(card.page_id);
      cards.set(card.page_id, checkedCard(card));
    }
    if (data.next_cursor === null) return [...cards.values()];
    cursor = data.next_cursor;
    if (!cursor || cursors.has(cursor)) throw new Error("Invalid Anki cursor");
    cursors.add(cursor);
    const candidate = onFirst && cards.values().next().value;
    if (candidate && onFirst) {
      onFirst(candidate);
      onFirst = undefined;
    }
  }
}

export async function loadBlocks(page_id: string, signal: AbortSignal) {
  const { data, error, response } = await loadCollection(
    signal,
    (options) =>
      api.GET("/api/rust/anki/{page_id}/blocks", {
        ...options,
        params: { path: { page_id } },
      }),
    readDeadline + 30_000,
  );
  if (response.status === 404 && error?.error === "Card not found")
    throw new CardNotFound();
  if (
    response.status === 500 &&
    error?.error === "Card exceeds the renderer nesting limit"
  )
    throw new CardTooDeep();
  if (
    !data ||
    ![data.front, data.back, data.explanation].every(
      (spec) => spec?.elements?.[spec.root]?.type === "Column",
    )
  ) {
    throw new Error("Invalid Anki sections");
  }
  return data;
}

export async function saveCard(change: Change, signal: AbortSignal) {
  const { data } = await loadCollection(
    signal,
    (options) => {
      if (change.type === "create")
        return api.POST("/api/rust/anki", { ...options, body: {} });
      const params = { path: { page_id: change.page_id } };
      if (change.type === "flag") {
        return api.PATCH("/api/rust/anki/{page_id}", {
          ...options,
          params,
          body: { is_review_required: change.required },
        });
      }
      return api.POST("/api/rust/anki/{page_id}/reviews", {
        ...options,
        params,
        body: { rating: change.rating },
      });
    },
    change.type === "create" ? undefined : readDeadline + 8_000,
  );
  const saved = checkedCard(data);
  if (change.type !== "create" && saved.page_id !== change.page_id)
    throw new Error("Unexpected Anki card");
  return saved;
}
