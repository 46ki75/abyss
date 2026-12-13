import { ElmInlineText, ElmMdiIcon } from "@elmethis/solid";
import { mdiEarth, mdiStar, mdiTagEdit } from "@mdi/js";
import { createSignal, Show } from "solid-js";
import type { BookmarkItem } from "../../containers/bookmark-model";
import styles from "./Bookmark.module.css";

export function Bookmark(props: { item: BookmarkItem; primary?: boolean }) {
  const [broken, setBroken] = createSignal(false);
  return (
    <div class={[styles.card, props.primary && styles.primary]}>
      <Show when={props.item.editUrl}>
        <a
          class={styles.edit}
          href={props.item.editUrl}
          rel="noreferrer"
          aria-label={`Edit ${props.item.label}`}
          title="Edit in Notion"
        >
          <ElmMdiIcon path={mdiTagEdit} />
        </a>
      </Show>
      <a
        class={styles.link}
        href={props.item.url}
        rel="noreferrer"
        aria-label={props.item.url ? `Open ${props.item.label}` : undefined}
        title={props.item.url ? props.item.label : "No valid bookmark URL"}
      >
        <Show when={props.item.favorite}>
          <span class={styles.star}>
            <ElmMdiIcon path={mdiStar} label="Favorite" />
          </span>
        </Show>
        <span class={styles.icon} aria-hidden="true">
          <Show
            when={props.item.image && !broken()}
            fallback={props.item.emoji ?? <ElmMdiIcon path={mdiEarth} />}
          >
            <img
              alt=""
              width="32"
              height="32"
              loading="lazy"
              referrerpolicy="no-referrer"
              src={props.item.image}
              onError={() => setBroken(true)}
            />
          </Show>
        </span>
        <ElmInlineText class={styles.name} size="0.625rem">
          {props.item.label}
        </ElmInlineText>
      </a>
    </div>
  );
}
