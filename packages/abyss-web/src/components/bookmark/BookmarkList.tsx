import { ElmHeading, ElmMdiIcon, ElmTextField } from "@elmethis/solid";
import autoAnimate from "@formkit/auto-animate";
import { mdiMagnify, mdiTag } from "@mdi/js";
import Fuse from "fuse.js";
import { createMemo, createSignal, For, onSettled } from "solid-js";
import type { BookmarkItem } from "../../containers/bookmark-model";
import { Bookmark } from "./Bookmark";
import styles from "./BookmarkList.module.css";

export function BookmarkList(props: { bookmarks: BookmarkItem[] }) {
  const [query, setQuery] = createSignal("");
  const favorites = createMemo(() =>
    props.bookmarks.filter((item) => item.favorite),
  );
  const groups = createMemo(() =>
    Array.from(Map.groupBy(props.bookmarks, (item) => item.tag.id).values()),
  );
  const index = createMemo(
    () =>
      new Fuse(props.bookmarks, {
        keys: [
          { name: "label", weight: 0.7 },
          { name: "url", weight: 0.3 },
        ],
        threshold: 0.3,
      }),
  );
  const results = createMemo(() => {
    const keyword = query().trim();
    if (!keyword) return props.bookmarks.slice(0, 5);
    return index()
      .search(keyword, { limit: 5 })
      .map((match) => match.item);
  });

  function openFirst(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.isComposing) return;
    const url = results()[0]?.url;
    if (url) window.open(url, "_blank", "noopener,noreferrer");
    setQuery("");
  }

  let search!: HTMLInputElement;
  let suggestions!: HTMLDivElement;
  let tags!: HTMLDivElement;
  onSettled(() => {
    // ElmTextField 0.12 overrides type="search" with "text" during render.
    search.type = "search";
    const controllers = [autoAnimate(suggestions), autoAnimate(tags)];
    return () => controllers.forEach((controller) => controller.destroy?.());
  });

  return (
    <div class={styles.list}>
      <section aria-label="Search">
        <ElmHeading level={3}>Search</ElmHeading>
        <ElmTextField
          class={styles.field}
          ref={search}
          label="Name or URL"
          aria-label="Search by name or URL"
          icon={<ElmMdiIcon path={mdiMagnify} size="1rem" />}
          placeholder="Search bookmarks"
          suffix="Enter ↵"
          autocomplete="off"
          value={query()}
          onInput={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={openFirst}
        />
        <div
          class={styles.row}
          ref={(el) => {
            suggestions = el;
          }}
          role="group"
          aria-label="Search results"
        >
          <For
            each={results()}
            fallback={<span role="status">No matches</span>}
          >
            {(item, position) => (
              <Bookmark item={item} primary={position() === 0} />
            )}
          </For>
        </div>
      </section>
      <section aria-label="Favorites">
        <ElmHeading level={3}>Favorites</ElmHeading>
        <div class={[styles.row, styles.favorites]}>
          <For each={favorites()} fallback={<span>No favorites</span>}>
            {(item) => <Bookmark item={item} />}
          </For>
        </div>
      </section>
      <div
        class={styles.tags}
        ref={(el) => {
          tags = el;
        }}
      >
        <For each={groups()}>
          {(items) => (
            <section aria-label={items[0].tag.name}>
              <h3 class={styles.tag} style={{ "--tag": items[0].tag.color }}>
                <ElmMdiIcon path={mdiTag} />
                {items[0].tag.name}
              </h3>
              <div class={styles.row}>
                <For each={items}>{(item) => <Bookmark item={item} />}</For>
              </div>
            </section>
          )}
        </For>
      </div>
    </div>
  );
}
