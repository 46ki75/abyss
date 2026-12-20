import { useQueryClient } from "@tanstack/solid-query";
import { createSignal, onSettled, Show } from "solid-js";
import { BookmarkList } from "../components/bookmark/BookmarkList";
import { Collection } from "../components/collection/Collection";
import { api, loadCollection } from "../openapi/client";
import { mapBookmark, type BookmarkItem } from "./bookmark-model";

const queryKey = ["bookmarks"];

async function loadBookmarks({ signal }: { signal: AbortSignal }) {
  const { data } = await loadCollection(signal, (options) =>
    api.GET("/api/rust/bookmark", options),
  );
  if (!Array.isArray(data)) throw new Error("Bookmarks unavailable");
  return data.map(mapBookmark);
}

export function BookmarkContainer() {
  const client = useQueryClient();
  const [bookmarks, setBookmarks] = createSignal<BookmarkItem[]>([]);
  const [status, setStatus] = createSignal<"loading" | "ready" | "error">(
    "loading",
  );

  async function load() {
    setStatus("loading");
    try {
      setBookmarks(
        await client.fetchQuery({ queryKey, queryFn: loadBookmarks }),
      );
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }

  function refresh() {
    client.removeQueries({ queryKey });
    void load();
  }

  // Private records must never be fetched or serialized during prerendering.
  onSettled(() => {
    void load();
    return () => void client.cancelQueries({ queryKey });
  });

  return (
    <Collection
      label="Bookmarks"
      heading="Bookmark"
      refreshLabel="Refresh bookmarks"
      busy={status() === "loading"}
      onRefresh={refresh}
      error={
        status() === "error"
          ? "Could not load bookmarks. Refresh to try again."
          : undefined
      }
    >
      <Show
        when={bookmarks().length > 0}
        fallback={
          <Show when={status() !== "error"}>
            <p role="status">
              {status() === "loading"
                ? "Loading bookmarks…"
                : "No bookmarks yet."}
            </p>
          </Show>
        }
      >
        <BookmarkList bookmarks={bookmarks()} />
      </Show>
    </Collection>
  );
}
