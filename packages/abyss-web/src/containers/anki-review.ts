import { useQueryClient } from "@tanstack/solid-query";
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
import { ankiLifetime } from "../queries";
import { webUrl } from "../web-url";

interface Pass {
  cards: Card[];
  index: number;
}

interface Review {
  cards?: Card[];
  index: number;
  blocks?: Blocks;
  pending?: "queue" | "preview" | "blocks" | Change["type"];
  queueError?: string;
  blockError?: string;
  uncertain?: Change["type"];
  created?: Card;
}

const passKey = ["anki", "pass"];

function blockQuery({ page_id, updated_at }: Card) {
  return {
    queryKey: ["anki", "blocks", page_id, updated_at],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      loadBlocks(page_id, signal),
  };
}

export function createAnkiReview() {
  const client = useQueryClient();
  const lifetime = new AbortController();
  onCleanup(() => {
    lifetime.abort();
    void client.cancelQueries({ queryKey: ["anki"] });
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

  async function readCard(card: Card) {
    try {
      return { blocks: await client.fetchQuery(blockQuery(card)) };
    } catch (error) {
      const blockError =
        error instanceof CardTooDeep
          ? "Reduce the block nesting in Notion, then refresh this card."
          : error instanceof CardNotFound
            ? "Card not found. Refresh the queue to reload the available cards."
            : "Could not load this card. Refresh the card to try again.";
      return { blockError };
    }
  }

  async function showCard(next: Review, started?: ReturnType<typeof readCard>) {
    const card = next.cards?.[next.index];
    if (!card) {
      setState(next);
      return;
    }
    // Keep a confirmed preview mounted, but publish totals immediately if
    // its blocks are still in flight when the final page arrives.
    if (!started || latest.pending !== "preview")
      setState({ ...next, pending: "blocks" });
    const content = await (started ?? readCard(card));
    if (lifetime.signal.aborted) return;
    setState({ ...next, blockError: undefined, ...content });
    const following = next.cards?.[next.index + 1];
    if (content.blocks && following)
      void client.prefetchQuery(blockQuery(following));
  }

  async function reload() {
    const previous = latest;
    const loading: Review = { ...previous, pending: "queue" };
    setState(loading);
    client.removeQueries({ queryKey: ["anki"] });
    const { signal } = lifetime;
    let preview: { card: Card; read: ReturnType<typeof readCard> } | undefined;
    function startPreview(card: Card) {
      if (signal.aborted) return;
      const read = readCard(card);
      preview = { card, read };
      void read.then(({ blocks }) => {
        if (blocks && !signal.aborted && latest === loading)
          setState({ cards: [card], index: 0, blocks, pending: "preview" });
      });
    }
    try {
      const cards = await loadQueue({
        signal,
        // A manual refresh retains the previous pass until the new one is complete.
        onFirst: previous.cards ? undefined : startPreview,
      });
      if (signal.aborted) return;
      const pass = { cards, index: 0 };
      client.setQueryData(passKey, pass);
      if (preview) {
        const { card } = preview;
        const index = cards.findIndex(
          (item) =>
            item.page_id === card.page_id &&
            item.updated_at === card.updated_at,
        );
        // A moved card can still reuse its blocks. Only evict an obsolete revision.
        if (index < 0) client.removeQueries(blockQuery(card));
        if (index !== 0) preview = undefined;
      }
      await showCard(pass, preview?.read);
    } catch (error) {
      if (signal.aborted) return;
      client.removeQueries({ queryKey: ["anki"] });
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
    const cached = client.getQueryState<Pass>(passKey);
    const now = Date.now();
    // A due boundary only expires the snapshot. Only the server sets is_due.
    if (
      cached?.data &&
      now - cached.dataUpdatedAt < ankiLifetime &&
      !cached.data.cards.some(
        (card) => !card.is_due && Date.parse(card.next_review_at) <= now,
      )
    )
      void showCard(cached.data);
    else void reload();
  });

  async function save(change: Change) {
    const previous =
      change.type === "create" ? { ...view(), created: undefined } : view();
    const cards = previous.cards;
    if (!cards || !ready() || previous.uncertain) return;
    setState({ ...previous, pending: change.type });
    // Evict before dispatch: navigating away or losing the response must not
    // restore a potentially graded card. Creation needs a new server order.
    const updatedAt = client.getQueryState(passKey)?.dataUpdatedAt;
    client.removeQueries({ queryKey: passKey });
    let saved: Card;
    try {
      saved = await saveCard(change, lifetime.signal);
    } catch {
      // A failed response doesn't tell us whether Notion applied the write.
      // Only an explicit, successful queue reload enables writes again.
      if (!lifetime.signal.aborted)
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
    const index = previous.index + (change.type === "grade" ? 1 : 0);
    // A single confirmed write must not extend the whole queue's lifetime.
    if (updatedAt !== undefined)
      client.setQueryData(passKey, { cards: updated, index }, { updatedAt });
    if (change.type === "flag") setState({ ...previous, cards: updated });
    else {
      client.removeQueries(blockQuery(cards[previous.index]));
      await showCard({ cards: updated, index, created: previous.created });
    }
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
      const card = current();
      if (ready() && card) {
        client.removeQueries(blockQuery(card));
        void showCard(view());
      }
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
