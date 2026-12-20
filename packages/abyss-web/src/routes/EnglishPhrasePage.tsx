import { useQuery, useQueryClient } from "@tanstack/solid-query";
import {
  createEffect,
  createMemo,
  createSignal,
  markRaw,
  Show,
} from "solid-js";
import { Collection } from "../components/collection/Collection";
import { EnglishPhraseContainer } from "../containers/EnglishPhraseContainer";
import { hasKeyboardFocus } from "../focus";
import { api, loadCollection } from "../openapi/client";
import type { components } from "../openapi/schema";
import { createPointerHold } from "../pointer";
import { collectionLifetime } from "../queries";
import { webUrl } from "../web-url";
import styles from "./EnglishPhrasePage.module.css";

type Phrase = components["schemas"]["EnglishPhraseResponse"];

const queryKey = ["english-phrase"];

export function EnglishPhrasePage() {
  // A stale mount would select an old first phrase and preserve that ID
  // during revalidation. Only refreshes within practice should do that.
  useQueryClient().removeQueries({
    queryKey,
    type: "inactive",
    predicate: (query) => query.isStaleByTime(collectionLifetime),
  });
  const query = useQuery(() => ({
    queryKey,
    queryFn: async ({ signal }) => {
      const { data } = await loadCollection(signal, (options) =>
        api.GET("/api/rust/english-phrase", options),
      );
      if (!Array.isArray(data)) throw new Error("English phrases unavailable");
      return data;
    },
    select: (data) => markRaw(data),
  }));

  const held = createPointerHold();
  // Isolate navigation from pending queries. Chromium hit-tests a tap again
  // on release, so publish settled data only after the original target fires.
  // Removing the placeholder early would clamp scrollY on short screens.
  const [loading] = createSignal<boolean>((previous = true) =>
    held() ? previous : query.isPending,
  );
  const [items, setItems] = createSignal<Phrase[]>();
  createEffect(
    () => (!held() && query.isSuccess ? query.data : undefined),
    (data) => {
      if (data) setItems(data);
    },
  );

  return (
    <Collection
      label="English phrases"
      refreshLabel="Refresh English phrases"
      busy={query.isFetching}
      onRefresh={() => void query.refetch()}
      error={
        query.isError
          ? "Could not load English phrases. Refresh to try again."
          : undefined
      }
    >
      <Show when={loading()}>
        <p role="status">Loading English phrases…</p>
      </Show>
      <Show when={items()}>{(data) => <Practice items={data()} />}</Show>
    </Collection>
  );
}

function Practice(props: { items: Phrase[] }) {
  const positions = createMemo(
    () => new Map(props.items.map(({ id }, index) => [id, index])),
  );
  // Track the whole ID map even on the first run, before a selection exists.
  const [selectedId, setSelectedId] = createSignal<string | undefined>((id) => {
    const pages = positions();
    return id && pages.has(id) ? id : props.items[0]?.id;
  });
  const index = () => positions().get(selectedId() ?? "") ?? 0;

  let practice!: HTMLDivElement;
  let position!: HTMLDivElement;
  let reference: HTMLDivElement | undefined;
  let empty: HTMLParagraphElement | undefined;

  function focusContent() {
    const target = reference?.isConnected ? reference : empty;
    if (!target?.isConnected) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  }

  function handleFocusOut(event: FocusEvent) {
    const previous = event.target;
    // The recorder owns focus when replacing its playback controls.
    if (
      event.relatedTarget ||
      !(previous instanceof Element) ||
      previous instanceof HTMLMediaElement
    )
      return;
    // Navigation or a delayed refresh can remove a focused link or control.
    // Wait for the new content and don't override an existing focus transfer.
    queueMicrotask(() => {
      if (previous.isConnected || document.activeElement !== document.body)
        return;
      focusContent();
    });
  }

  let requestedId: string | undefined;
  createEffect(selectedId, (id) => {
    const advanced = id !== undefined && id === requestedId;
    requestedId = undefined;
    const focused = document.activeElement;
    (id ? position : empty)?.scrollIntoView({ block: "nearest" });
    // Only an explicit shortcut should interrupt navigation outside practice.
    if (
      hasKeyboardFocus(focused) &&
      !practice.contains(focused) &&
      focused.getBoundingClientRect().top < 0
    ) {
      if (advanced) focusContent();
      else focused.scrollIntoView({ block: "nearest" });
    }
  });

  function next() {
    requestedId = props.items[(index() + 1) % props.items.length].id;
    setSelectedId(requestedId);
  }

  const current = () => props.items[index()];
  const phraseProps = createMemo(() => {
    const phrase = current();
    if (!phrase) return;
    return {
      phraseId: phrase.id,
      referenceRef(element: HTMLDivElement) {
        reference = element;
      },
      text: phrase.text,
      spec: phrase.spec,
      tts: webUrl(phrase.tts ?? "", true),
      onNext: props.items.length > 1 ? next : undefined,
    };
  });

  return (
    <div ref={practice} onFocusOut={handleFocusOut}>
      <Show
        when={current()}
        fallback={
          <p ref={empty} role="status">
            No English phrases yet.
          </p>
        }
      >
        {(phrase) => (
          <div ref={position} class={styles.position}>
            <span>
              Phrase {index() + 1} of {props.items.length}
            </span>
            {/* Replacing the anchor cancels a pending click on the old URL. */}
            <Show when={webUrl(phrase().url)} keyed>
              {(url) => (
                <a href={url} target="_blank" rel="noopener noreferrer">
                  Open in Notion
                </a>
              )}
            </Show>
          </div>
        )}
      </Show>
      <EnglishPhraseContainer phrase={phraseProps()} emptyRef={() => empty} />
    </div>
  );
}
