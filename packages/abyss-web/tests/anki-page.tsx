import type { components } from "../src/openapi/schema";
import { AnkiPage } from "../src/routes/AnkiPage";
import { renderCollection } from "./collection";

export function queue(
  items: components["schemas"]["AnkiResponse"][],
  next_cursor: string | null = null,
) {
  return Response.json({ items, next_cursor });
}

export function renderAnki(...responses: (Response | Promise<Response>)[]) {
  const view = renderCollection(AnkiPage, responses);
  return {
    ...view,
    button: (name: string) =>
      view.getByRole<HTMLButtonElement>("button", { name }),
  };
}
