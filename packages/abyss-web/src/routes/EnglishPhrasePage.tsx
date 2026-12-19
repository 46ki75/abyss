import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/solid-query";
import {
  createEffect,
  createMemo,
  createSignal,
  markRaw,
  Show,
} from "solid-js";
import { Collection } from "../components/collection/Collection";
import { EnglishPhraseContainer } from "../containers/EnglishPhraseContainer";
import { api } from "../openapi/client";
import type { components } from "../openapi/schema";
import { webUrl } from "../web-url";
import styles from "./EnglishPhrasePage.module.css";

type Phrase = components["schemas"]["EnglishPhraseResponse"];

export function EnglishPhrasePage() {
  const client = new QueryClient();
  return (
    <QueryClientProvider client={client}>
      <EnglishPhrases />
    </QueryClientProvider>
  );
}

function EnglishPhrases() {
  const query = useQuery(() => ({
    queryKey: ["english-phrase"],
    queryFn: async ({ signal }) => {
      const { data } = await api.GET("/api/rust/english-phrase", {
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      });
      if (!Array.isArray(data)) throw new Error("English phrases unavailable");
      return data;
    },
    select: (data) => markRaw(data),
    retry: false,
    networkMode: "always",
    staleTime: Infinity,
    gcTime: 0,
  }));

  // Publish only settled arrays. Reading the pending query store from Practice
  // would hold local navigation until the refresh finishes.
  const [items, setItems] = createSignal<Phrase[]>();
  createEffect(
    () => (query.isSuccess ? query.data : undefined),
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
      <Show when={query.isPending}>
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

  let position!: HTMLDivElement;
  createEffect(selectedId, (id) => {
    if (id) position.scrollIntoView({ block: "nearest" });
  });

  function next() {
    setSelectedId(props.items[(index() + 1) % props.items.length].id);
  }

  const current = () => props.items[index()];
  const phraseProps = createMemo(() => {
    const phrase = current();
    if (!phrase) return;
    return {
      phraseId: phrase.id,
      text: phrase.text,
      spec: phrase.spec,
      tts: webUrl(phrase.tts ?? "", true),
      onNext: props.items.length > 1 ? next : undefined,
    };
  });

  return (
    <>
      <Show
        when={current()}
        fallback={<p role="status">No English phrases yet.</p>}
      >
        {(phrase) => (
          <div ref={position} class={styles.position}>
            <span>
              Phrase {index() + 1} of {props.items.length}
            </span>
            <Show when={webUrl(phrase().url)}>
              {(url) => (
                <a href={url()} target="_blank" rel="noopener noreferrer">
                  Open in Notion
                </a>
              )}
            </Show>
          </div>
        )}
      </Show>
      <EnglishPhraseContainer phrase={phraseProps()} />
    </>
  );
}
