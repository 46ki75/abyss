import { QueryClient } from "@tanstack/solid-query";
import { createMemo, createSignal, onCleanup, onSettled } from "solid-js";
import {
  type Blocks,
  type Card,
  CardNotFound,
  CardTooDeep,
  type Change,
  IncompleteQueue,
  loadBlocks,
  loadQueue,
  saveCard,
} from "../openapi/anki";
import { createPointerHold } from "../pointer";
import { webUrl } from "../web-url";

interface Review {
  cards?: Card[];
  index: number;
  blocks?: Blocks;
  pending?: "queue" | "blocks" | Change["type"];
  queueError?: string;
  blockError?: string;
  uncertain?: Change["type"];
  created?: Card;
}

export function createAnkiReview() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        networkMode: "always",
        gcTime: 0,
        structuralSharing: false,
      },
    },
  });
  const lifetime = new AbortController();
  onCleanup(() => {
    lifetime.abort();
    client.clear();
  });

  const held = createPointerHold();
  // Solid batches signal writes. Check the latest snapshot synchronously so
  // two activations in one turn cannot submit the same change twice.
  let latest: Review = { index: 0, pending: "queue" };
  const [state, publish] = createSignal(latest);
  function setState(next: Review) {
    latest = next;
    publish(next);
  }
  // Publish a complete transition after click dispatch. A delayed touch must
  // never land on the next card's flag, editor, or grading controls.
  const [view] = createSignal<Review>((previous) =>
    held() && previous ? previous : state(),
  );
  const busy = () => !!state().pending || state() !== view();
  const current = createMemo(() => view().cards?.[view().index]);
  const due = createMemo(
    () => view().cards?.filter((card) => card.is_due).length ?? 0,
  );

  const ready = () =>
    !lifetime.signal.aborted && !latest.pending && latest === view();

  async function showCard(next: Review) {
    const card = next.cards?.[next.index];
    if (!card) {
      setState(next);
      return;
    }
    setState({ ...next, pending: "blocks" });
    try {
      const blocks = await client.fetchQuery({
        queryKey: ["anki", card.page_id, "blocks"],
        queryFn: ({ signal }) => loadBlocks(card.page_id, signal),
      });
      setState({ ...next, blocks, blockError: undefined });
    } catch (error) {
      const blockError =
        error instanceof CardTooDeep
          ? "Reduce the block nesting in Notion, then refresh this card."
          : error instanceof CardNotFound
            ? "Card not found. Refresh the queue to reload the available cards."
            : "Could not load this card. Refresh the card to try again.";
      setState({ ...next, blockError });
    }
  }

  async function reload() {
    const previous = state();
    setState({ ...previous, pending: "queue" });
    try {
      const cards = await client.fetchQuery({
        queryKey: ["anki"],
        queryFn: loadQueue,
      });
      if (!lifetime.signal.aborted) await showCard({ cards, index: 0 });
    } catch (error) {
      setState({
        ...previous,
        pending: undefined,
        queueError:
          error instanceof IncompleteQueue
            ? "Notion could not return the full queue. Check the 10,000-card limit."
            : "Could not load the Anki queue. Refresh to try again.",
      });
    }
  }
  onSettled(() => {
    void reload();
  });

  async function save(change: Change) {
    const previous =
      change.type === "create" ? { ...view(), created: undefined } : view();
    const cards = previous.cards;
    if (!cards || !ready() || previous.uncertain) return;
    setState({ ...previous, pending: change.type });
    let saved: Card;
    try {
      saved = await saveCard(change, lifetime.signal);
    } catch {
      // A failed response doesn't tell us whether Notion applied the write.
      // Only an explicit, successful queue reload enables writes again.
      setState({ ...previous, uncertain: change.type });
      return;
    }
    if (lifetime.signal.aborted) return;
    if (change.type === "create") {
      setState({ ...previous, created: saved });
      const url = webUrl(saved.url);
      if (url) window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    const updated = cards.slice();
    updated[previous.index] = saved;
    if (change.type === "flag") setState({ ...previous, cards: updated });
    else
      await showCard({
        cards: updated,
        index: previous.index + 1,
        created: previous.created,
      });
  }

  return {
    view,
    held,
    busy,
    current,
    due,
    refreshQueue() {
      if (ready()) void reload();
    },
    refreshCard() {
      if (ready()) void showCard(view());
    },
    create() {
      void save({ type: "create" });
    },
    toggle() {
      const card = current();
      if (card)
        void save({
          type: "flag",
          page_id: card.page_id,
          required: !card.is_review_required,
        });
    },
    grade(rating: number) {
      const card = current();
      if (card && view().blocks && !view().blockError)
        void save({ type: "grade", page_id: card.page_id, rating });
    },
  };
}
