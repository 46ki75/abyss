import { render } from "@solidjs/testing-library";
import { api } from "../src/openapi/client";
import type { components } from "../src/openapi/schema";
import { CollectionQueries } from "../src/queries";
import { EnglishPhrasePage } from "../src/routes/EnglishPhrasePage";

export function renderPage(...responses: (Response | Promise<Response>)[]) {
  const requests: Request[] = [];
  const stub = {
    onRequest({ request }: { request: Request }) {
      requests.push(request);
      const response = responses.shift();
      if (!response) throw new Error("Unexpected English phrase request");
      return response;
    },
  };
  api.use(stub);
  return {
    ...render(() => (
      <CollectionQueries>
        <EnglishPhrasePage />
      </CollectionQueries>
    )),
    requests,
    [Symbol.dispose]: () => api.eject(stub),
  };
}

export function phrase(
  id: string,
  text: string,
): components["schemas"]["EnglishPhraseResponse"] {
  return {
    id,
    text,
    description: `Private title ${id}`,
    tts: null,
    url: `https://notion.test/${id}`,
    spec: {
      root: "root",
      elements: {
        root: { type: "Column", props: {}, children: [id] },
        [id]: { type: "Paragraph", props: {}, children: ["word"] },
        word: { type: "RichText", props: { text, decoration: ["bold"] } },
      },
    },
  };
}
