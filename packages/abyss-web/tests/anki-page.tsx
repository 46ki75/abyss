import { render } from "@solidjs/testing-library";
import { api } from "../src/openapi/client";
import type { components } from "../src/openapi/schema";
import { AnkiPage } from "../src/routes/AnkiPage";

export function queue(
  items: components["schemas"]["AnkiResponse"][],
  next_cursor: string | null = null,
) {
  return Response.json({ items, next_cursor });
}

export function renderAnki(...responses: (Response | Promise<Response>)[]) {
  const requests: Request[] = [];
  const stub = {
    onRequest({ request }: { request: Request }) {
      requests.push(request);
      const response = responses.shift();
      if (!response) throw new Error("Unexpected Anki request");
      return response;
    },
  };
  api.use(stub);
  const view = render(() => <AnkiPage />);
  return {
    ...view,
    requests,
    button: (name: string) =>
      view.getByRole<HTMLButtonElement>("button", { name }),
    [Symbol.dispose]: () => api.eject(stub),
  };
}
