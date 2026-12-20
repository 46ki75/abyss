import { render } from "@solidjs/testing-library";
import { type Component, createSignal, flush, Show } from "solid-js";
import { api } from "../src/openapi/client";
import { CollectionQueries } from "../src/queries";

/** Remount the route without replacing the app shell's query cache. */
export function renderCollection(
  Page: Component,
  responses: (Response | Promise<Response>)[],
) {
  const requests: Request[] = [];
  const stub = {
    onRequest({ request }: { request: Request }) {
      requests.push(request);
      const response = responses.shift();
      if (!response) throw new Error("Unexpected collection request");
      return response;
    },
  };
  api.use(stub);
  const [mounted, setMounted] = createSignal(true);
  const view = render(() => (
    <CollectionQueries>
      <Show when={mounted()}>
        <Page />
      </Show>
    </CollectionQueries>
  ));
  return {
    ...view,
    revisit() {
      flush(() => setMounted(false));
      flush(() => setMounted(true));
    },
    requests,
    [Symbol.dispose]: () => api.eject(stub),
  };
}
