import { createSignal, onSettled, Show } from "solid-js";
import { BookmarkList } from "../components/bookmark/BookmarkList";
import { Collection } from "../components/collection/Collection";
import { api } from "../openapi/client";
import { mapBookmark, type BookmarkItem } from "./bookmark-model";

export function BookmarkContainer() {
  const [bookmarks, setBookmarks] = createSignal<BookmarkItem[]>([]);
  const [status, setStatus] = createSignal<"loading" | "ready" | "error">(
    "loading",
  );
  const controller = new AbortController();

  async function refresh() {
    setStatus("loading");
    try {
      const { data } = await api.GET("/api/rust/bookmark", {
        cache: "no-store",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(15000),
        ]),
      });
      if (!data) {
        setStatus("error");
        return;
      }
      setBookmarks(data.map(mapBookmark));
      setStatus("ready");
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    }
  }

  // Private records must never be fetched or serialized during prerendering.
  onSettled(() => {
    void refresh();
    return () => controller.abort();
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
