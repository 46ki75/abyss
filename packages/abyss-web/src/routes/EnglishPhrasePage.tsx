import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/solid-query";
import { createMemo, createSignal, Show } from "solid-js";
import { Collection } from "../components/collection/Collection";
import { EnglishPhraseContainer } from "../containers/EnglishPhraseContainer";
import { api } from "../openapi/client";
import type { components } from "../openapi/schema";
import { webUrl } from "../web-url";
import styles from "./EnglishPhrasePage.module.css";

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
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  }));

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
      <Show when={query.isSuccess || query.isRefetchError}>
        <Practice items={query.data} />
      </Show>
    </Collection>
  );
}

function Practice(props: {
  items: components["schemas"]["EnglishPhraseResponse"][];
}) {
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
  function next() {
    setSelectedId(props.items[(index() + 1) % props.items.length].id);
    if (position.getBoundingClientRect().top < 0) position.scrollIntoView();
  }

  return (
    <Show
      when={props.items[index()]}
      fallback={<p role="status">No English phrases yet.</p>}
    >
      {(phrase) => (
        <>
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
          <EnglishPhraseContainer
            text={phrase().text}
            spec={phrase().spec}
            tts={webUrl(phrase().tts ?? "", true)}
            onNext={props.items.length > 1 ? next : undefined}
          />
        </>
      )}
    </Show>
  );
}
