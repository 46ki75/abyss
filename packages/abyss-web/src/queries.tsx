import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { onCleanup, type ParentProps } from "solid-js";

export const collectionLifetime = 30 * 60_000;
export const ankiLifetime = 5 * 60_000;

/** One in-memory cache per app shell, never shared across server renders. */
export function CollectionQueries(props: ParentProps) {
  const client = new QueryClient({
    defaultOptions: {
      dehydrate: { shouldDehydrateQuery: () => false },
      queries: {
        staleTime: collectionLifetime,
        gcTime: collectionLifetime,
        retry: false,
        networkMode: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  });
  client.setQueryDefaults(["anki"], {
    staleTime: ankiLifetime,
    gcTime: ankiLifetime,
    structuralSharing: false,
  });
  onCleanup(() => client.clear());
  return (
    <QueryClientProvider client={client}>{props.children}</QueryClientProvider>
  );
}
